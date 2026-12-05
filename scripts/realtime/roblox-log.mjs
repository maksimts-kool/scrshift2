// Real-time source: the Roblox client's own log file.
//
// The official SCR Hub site (which the companion used to scrape) shut down in
// October 2026. What's left is SCR's client scripts printing every
// announcement they play to the output log, which Roblox mirrors to disk:
//
//   ... [FLog::CreatorOutput] Playing onboard announcement on {guid}: Approaching/Bodin/./MindTheGap
//   ... [FLog::CreatorOutput] Playing onboard announcement on {guid}: ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton
//   ... [FLog::CreatorOutput] Playing onboard announcement on {guid}: TrainToM/Stepford Bay/./CallingAt/Cadoxton/,/And/Stepford Bay/./NextStation/Cadoxton
//   ... [FLog::CreatorOutput] Playing station announcement on Beechley: Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay/./CallingAt/,/Cadoxton/,/And/Stepford Bay/./3Car
//
// Onboard announcements arrive for EVERY train in the server, keyed by a
// per-train GUID that stays stable; station announcements only for stations
// near the local player (that's what makes them a "where am I" signal). The
// log never says which train is the player's — the frontend picks it by
// matching the planned leg (src/lib/realtime.ts). This module only tails the
// file and folds it into per-train journeys + station boards.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** SCR's main place; any place that prints [SCR_SETUP] counts too */
export const SCR_PLACE_ID = 696347899;
/** keep this much history in memory / in the feed */
const KEEP_MS = 4 * 60 * 60 * 1000;
/** a train silent this long, or a destination change, starts a new journey */
const JOURNEY_GAP_MS = 30 * 60 * 1000;
/** log untouched this long = Roblox probably closed */
const STALE_MS = 3 * 60 * 1000;
/** log written this recently = Roblox is running, whatever the process list says */
const FRESH_MS = 60 * 1000;

// ---------- where Roblox keeps its logs ----------

export function defaultLogDirs(env = process.env, platform = process.platform) {
  const home = os.homedir();
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    return [path.join(local, "Roblox", "logs")];
  }
  if (platform === "darwin") return [path.join(home, "Library", "Logs", "Roblox")];
  // Linux: Sober (Flatpak) writes the stock Roblox logs under appData/logs
  return [
    path.join(home, ".var", "app", "org.vinegarhq.Sober", "data", "sober", "appData", "logs"),
  ];
}

/** newest Roblox *player* log across the given dirs (Studio logs skipped) */
export function findLatestLog(dirs) {
  let best = null;
  for (const dir of dirs) {
    let names;
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(".log") || /studio/i.test(name)) continue;
      const file = path.join(dir, name);
      try {
        const st = fs.statSync(file);
        if (st.isFile() && (!best || st.mtimeMs > best.mtimeMs)) {
          best = { file, mtimeMs: st.mtimeMs };
        }
      } catch {
        /* vanished between readdir and stat */
      }
    }
  }
  return best;
}

// ---------- is the Roblox client running? ----------

/**
 * Linux process names (/proc/<pid>/comm, cut at 15 characters) of a Roblox
 * client: Sober, or the Windows player under Wine/Vinegar.
 */
const LINUX_ROBLOX = /^(sober|RobloxPlayerBet|RobloxPlayerBeta\.exe)$/i;

/**
 * true / false whether a Roblox player process is running on this PC, or null
 * when that can't be told (the caller then goes by the log alone).
 */
export async function isRobloxRunning(platform = process.platform) {
  try {
    if (platform === "linux") {
      for (const pid of await fs.promises.readdir("/proc")) {
        if (!/^\d+$/.test(pid)) continue;
        let comm;
        try {
          comm = (await fs.promises.readFile(`/proc/${pid}/comm`, "utf8")).trim();
        } catch {
          continue; // exited meanwhile
        }
        if (LINUX_ROBLOX.test(comm)) return true;
      }
      return false;
    }
    if (platform === "win32") {
      const out = await run("tasklist", ["/FI", "IMAGENAME eq RobloxPlayerBeta.exe", "/NH", "/FO", "CSV"]);
      return /RobloxPlayerBeta\.exe/i.test(out);
    }
    if (platform === "darwin") {
      return (await run("pgrep", ["-x", "RobloxPlayer"]).catch(() => "")).trim() !== "";
    }
  } catch {
    /* fall through */
  }
  return null;
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, timeout: 5000 }, (err, stdout) =>
      err ? reject(err) : resolve(stdout),
    );
  });
}

// ---------- line + announcement parsing (pure) ----------

const LINE_RE =
  /^(?:info: Roblox: )?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z),[^[]*\[FLog::(\w+)\]\s?(.*)$/;

/** split "A/./B/,/C" into tokens, keeping "." and "," as separators */
const tokens = (s) =>
  s
    .split("/")
    .map((t) => t.trim())
    .filter(Boolean);

const isSep = (t) => t === "." || t === ",";

/** "CallingAt/,/A/,/B/,/And/C/." -> ["A","B","C"] */
function listAfter(toks, key) {
  const i = toks.indexOf(key);
  if (i < 0) return null;
  const out = [];
  for (let j = i + 1; j < toks.length; j++) {
    const t = toks[j];
    if (t === ".") break;
    if (t === "," || t === "And" || t === "Only") continue;
    out.push(t);
  }
  return out;
}

function after(toks, key) {
  const i = toks.indexOf(key);
  if (i < 0) return null;
  for (let j = i + 1; j < toks.length; j++) if (!isSep(toks[j])) return toks[j];
  return null;
}

/**
 * Onboard announcement -> what it tells us about that train.
 * kind: approaching (about to arrive at `station`), at (standing at
 * `station`), departed (just left its current station), other.
 */
export function parseOnboard(text) {
  const t = tokens(text);
  const out = {
    kind: "other",
    station: null,
    destination: null,
    nextStation: after(t, "NextStation"),
    callingAt: listAfter(t, "CallingAt"),
    operator: null,
    terminates: t.includes("FinishesJourney") || t.some((x) => /^Terminat/.test(x)),
  };
  if (t[0] === "Approaching") {
    out.kind = "approaching";
    out.station = t[1] ?? null;
  } else if (t[0] === "ThisIs") {
    out.kind = "at";
    out.station = t[1] ?? null;
  }
  const destIdx = t.findIndex((x) => x === "TrainFor" || /^TrainTo[A-Z]?$/.test(x));
  if (destIdx >= 0) {
    out.destination = t[destIdx + 1] ?? null;
    const m = t[destIdx].match(/^TrainTo([A-Z])$/);
    if (m) out.operator = m[1];
    // "TrainTo…" opens the post-departure announcement
    if (out.kind === "other" && destIdx === 0) out.kind = "departed";
  }
  return out;
}

const NUM_RE = /^Number(\d+)$/;

/** "ForThe/Number21/Number10" -> "21:10"; "Number21/Number0/Number5" -> "21:05" */
function timeAfter(toks, keys) {
  const i = toks.findIndex((x) => keys.includes(x));
  if (i < 0) return null;
  const nums = [];
  for (let j = i + 1; j < toks.length; j++) {
    const m = toks[j].match(NUM_RE);
    if (m) nums.push(Number(m[1]));
    else if (toks[j] === "Hundred" || toks[j] === "OClock") nums.push(0);
    else if (nums.length) break;
  }
  if (!nums.length || nums[0] > 23) return null;
  const min = nums.slice(1).reduce((a, b) => a + b, 0);
  if (min > 59) return null;
  return `${String(nums[0]).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Station (platform) announcement -> one departure-board fact. */
export function parseStation(station, text) {
  const t = tokens(text);
  let kind = "other";
  if (t.includes("PlatformAlteration")) kind = "alteration";
  else if (t.some((x) => /Cancel/i.test(x))) kind = "cancelled";
  else if (t.some((x) => /Delay|Late/i.test(x))) kind = "delayed";
  else if (t.includes("DoesNotStop")) kind = "passing";
  else if (t.some((x) => /^TerminatesHere/.test(x))) kind = "terminating";
  else if (t.includes("CallingAt") || t.includes("ForThe")) kind = "departure";

  let platform = null;
  const now = after(t, "NowDepartFrom");
  const platTok = (now && now.startsWith("Platform") ? now : null) ??
    t.find((x) => /^Platform[0-9A-Z]+$/.test(x) && x !== "PlatformAlteration");
  if (platTok) platform = platTok.slice("Platform".length);

  let operator = null;
  let destination = null;
  const opIdx = t.findIndex(
    (x) => /^[A-Z][A-Za-z]*To$/.test(x) && x !== "ChangeHereForServicesTo" && !x.startsWith("Train"),
  );
  if (opIdx >= 0) {
    operator = t[opIdx].slice(0, -2);
    destination = t[opIdx + 1] ?? null;
  }
  const cars = t.map((x) => x.match(/^(\d+)Car$/)).find(Boolean);
  const reasonIdx = t.findIndex((x) => /^ThisIsDueTo$/.test(x));
  return {
    station,
    kind,
    platform,
    time: timeAfter(t, ["ForThe", "The", "IsThe"]),
    operator,
    destination,
    via: after(t, "Via"),
    callingAt: listAfter(t, "CallingAt") ?? [],
    cars: cars ? Number(cars[1]) : null,
    reason: reasonIdx >= 0 ? (t[reasonIdx + 1] ?? null) : null,
    raw: text,
  };
}

/**
 * One raw log line -> a typed event, or null for anything we don't use.
 * Lines are `ISO,elapsed,thread,level[,Severity] [FLog::Channel] message`;
 * Sober's own copy prefixes them with "info: Roblox: ".
 */
export function parseLogLine(line) {
  const m = line.match(LINE_RE);
  if (!m) return null;
  const [, at, channel, msg] = m;
  let r;
  if ((r = msg.match(/^Playing onboard announcement on \{([0-9a-f-]+)\}: (.*)$/i))) {
    return { type: "onboard", at, trainId: r[1], ...parseOnboard(r[2]) };
  }
  if ((r = msg.match(/^Playing station announcement on (.+?): (.*)$/))) {
    return { type: "station", at, ...parseStation(r[1], r[2]) };
  }
  if ((r = msg.match(/! Joining game '[^']*' place (\d+)/))) {
    return { type: "join", at, placeId: Number(r[1]) };
  }
  if ((r = msg.match(/\bplaceid:(\d+), userid:(\d+)/i))) {
    return { type: "user", at, placeId: Number(r[1]), userId: Number(r[2]) };
  }
  if (/^\[SCR_SETUP\]|^SCR Version/.test(msg)) return { type: "scr", at };
  if (channel === "Network" && /Client:Disconnect|Disconnection Notification/i.test(msg)) {
    return { type: "leave", at };
  }
  return null;
}

// ---------- folding events into journeys (pure) ----------

const norm = (s) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function createLogState() {
  return {
    inGame: false,
    scr: false,
    placeId: null,
    userId: null,
    lastLineAt: null,
    /** guid -> journeys, oldest first */
    trains: new Map(),
    boards: [],
  };
}

/**
 * Station a "TrainTo…" (just departed) announcement refers to: the stop the
 * train reached after its previous departure. "Approaching" fires on a
 * distance trigger, so on short hops the next station's approach can come
 * BEFORE the departure call — hence "at" (doors open) wins, and among bare
 * approaches the first one does.
 */
function departedFrom(journeys) {
  const ev = journeys.flatMap((j) => j.events);
  let lastDep = -1;
  for (let k = ev.length - 1; k >= 0; k--) {
    if (ev[k].kind === "departed") {
      lastDep = k;
      break;
    }
  }
  const seg = ev.slice(lastDep + 1).filter((e) => e.station);
  const at = seg.filter((e) => e.kind === "at").pop();
  if (at) return at.station;
  if (seg.length) return seg[0].station;
  return null;
}

function newJourney(state, trainId, at) {
  return {
    id: `${trainId}@${at}`,
    trainId,
    destination: null,
    operator: null,
    callingAt: null,
    nextStation: null,
    terminus: null,
    events: [],
    firstAt: at,
    lastAt: at,
  };
}

function applyOnboard(state, e) {
  const list = state.trains.get(e.trainId) ?? [];
  state.trains.set(e.trainId, list);
  let cur = list[list.length - 1];
  const prevStation = departedFrom(list);

  const reachedTerminus =
    cur?.terminus != null &&
    cur.events.some((x) => norm(x.station) === norm(cur.terminus));
  const fresh =
    !cur ||
    Date.parse(e.at) - Date.parse(cur.lastAt) > JOURNEY_GAP_MS ||
    (e.destination && cur.destination && norm(e.destination) !== norm(cur.destination)) ||
    (reachedTerminus && !(e.station && norm(e.station) === norm(cur.terminus)) &&
      !(e.destination && norm(e.destination) === norm(cur.destination)));
  if (fresh) {
    cur = newJourney(state, e.trainId, e.at);
    list.push(cur);
  }

  if (e.destination) cur.destination = e.destination;
  if (e.operator) cur.operator = e.operator;
  if (e.callingAt?.length) cur.callingAt = e.callingAt;
  if (e.nextStation) cur.nextStation = e.nextStation;
  if (e.terminates && e.station) cur.terminus = e.station;
  if (e.kind === "approaching" && e.station && cur.destination &&
      norm(e.station) === norm(cur.destination)) {
    cur.terminus = e.station;
  }
  if (e.kind !== "other") {
    const station = e.kind === "departed" ? prevStation : e.station;
    cur.events.push({ at: e.at, kind: e.kind, station });
    if (cur.events.length > 300) cur.events.shift();
  }
  cur.lastAt = e.at;
}

/** fold one parsed event into the state (mutates) */
export function applyEvent(state, e) {
  state.lastLineAt = e.at;
  const enterScr = () => {
    state.inGame = true;
    state.scr = true;
  };
  switch (e.type) {
    case "join":
      // a new server (or a different game): trains from before are gone
      state.inGame = true;
      state.placeId = e.placeId;
      state.scr = e.placeId === SCR_PLACE_ID;
      state.trains.clear();
      state.boards = [];
      break;
    case "user":
      state.userId = e.userId;
      break;
    case "scr":
      enterScr();
      break;
    case "leave":
      state.inGame = false;
      break;
    case "onboard":
      enterScr();
      applyOnboard(state, e);
      break;
    case "station": {
      enterScr();
      const { type: _t, ...board } = e;
      state.boards.push(board);
      if (state.boards.length > 500) state.boards.shift();
      break;
    }
  }
}

function prune(state, nowMs) {
  const cutoff = nowMs - KEEP_MS;
  for (const [id, list] of state.trains) {
    const kept = list.filter((j) => Date.parse(j.lastAt) >= cutoff);
    if (kept.length) state.trains.set(id, kept);
    else state.trains.delete(id);
  }
  state.boards = state.boards.filter((b) => Date.parse(b.at) >= cutoff);
}

/** JSON feed the frontend consumes (see LogFeed in src/lib/realtime.ts) */
export function snapshot(
  state,
  { logFile = null, mtimeMs = null, nowMs = Date.now(), roblox = null } = {},
) {
  prune(state, nowMs);
  const stale = mtimeMs == null || nowMs - mtimeMs > STALE_MS;
  return {
    logFile,
    inGame: state.inGame && state.scr && !stale && roblox !== false,
    stale,
    placeId: state.placeId,
    userId: state.userId,
    lastLineAt: state.lastLineAt,
    capturedAt: new Date(nowMs).toISOString(),
    trains: [...state.trains.values()].flat(),
    boards: state.boards,
  };
}

// ---------- tailing the newest log file ----------

/**
 * Watches the newest Roblox log in `dirs`, reading appended lines once a
 * second; switches (and starts over) when Roblox opens a newer log.
 */
export function createLogWatcher({
  dirs = defaultLogDirs(),
  log = () => {},
  robloxRunning = isRobloxRunning,
} = {}) {
  let state = createLogState();
  let processSeen = null; // last process-list answer: true / false / null
  let probing = false;
  let lastSummary = null; // what was last written to the app log
  let file = null;
  let mtimeMs = null;
  let offset = 0;
  let partial = "";
  let timer = null;
  let error = null;
  let lastScan = 0;

  function readNew() {
    let fd;
    try {
      const st = fs.statSync(file);
      mtimeMs = st.mtimeMs;
      if (st.size < offset) {
        // truncated/rotated in place: start over
        offset = 0;
        partial = "";
        state = createLogState();
      }
      if (st.size === offset) return;
      fd = fs.openSync(file, "r");
      const buf = Buffer.alloc(st.size - offset);
      fs.readSync(fd, buf, 0, buf.length, offset);
      offset = st.size;
      const text = partial + buf.toString("utf8");
      const lines = text.split(/\r?\n/);
      partial = lines.pop() ?? "";
      for (const line of lines) {
        const e = parseLogLine(line);
        if (e) applyEvent(state, e);
      }
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }

  /** is Roblox running: the process list, overruled by a log still being written */
  function robloxNow(nowMs = Date.now()) {
    if (mtimeMs != null && nowMs - mtimeMs < FRESH_MS) return true;
    if (processSeen != null) return processSeen;
    return mtimeMs == null ? null : nowMs - mtimeMs <= STALE_MS;
  }

  function probe() {
    if (probing) return;
    probing = true;
    Promise.resolve()
      .then(() => robloxRunning())
      .then((v) => (processSeen = v ?? null), () => (processSeen = null))
      .finally(() => {
        probing = false;
        logChanges();
      });
  }

  function tick() {
    try {
      const now = Date.now();
      if (!file || now - lastScan > 5000) {
        lastScan = now;
        probe();
        const latest = findLatestLog(dirs);
        if (latest && latest.file !== file) {
          log(`Reading Roblox log ${latest.file}`);
          file = latest.file;
          offset = 0;
          partial = "";
          state = createLogState();
        }
      }
      if (file) readNew();
      error = null;
    } catch (e) {
      error = e?.message ?? String(e);
    }
    logChanges();
  }

  // one app-log line per change of state, not per tick
  function logChanges() {
    const st = watcher.getStatus();
    const summary = statusSummary(st);
    if (summary === lastSummary) return;
    lastSummary = summary;
    const extra =
      st.phase === "no-log"
        ? ` (looked in ${dirs.join(", ")})`
        : st.phase === "ready" && st.userId
          ? ` (Roblox user ${st.userId})`
          : "";
    if (!timer && st.phase === "stopped" && lastSummary === null) return;
    log(`Status: ${summary}${extra}`);
  }

  const watcher = {
    start() {
      if (timer) return;
      log(`Watching for Roblox logs in ${dirs.join(", ")}`);
      timer = setInterval(tick, 1000);
      tick();
    },
    stop() {
      if (timer) clearInterval(timer);
      if (timer) log("Stopped reading the Roblox log");
      timer = null;
      lastSummary = null;
    },
    getStatus() {
      const running = timer != null;
      const roblox = robloxNow();
      const feed = snapshot(state, { logFile: file, mtimeMs, roblox });
      let phase = "stopped";
      if (running) {
        if (error) phase = "error";
        else if (!file) phase = "no-log";
        else if (!feed.inGame) phase = "waiting";
        else phase = "ready";
      }
      return {
        phase,
        logFile: file,
        logDirs: dirs,
        userId: feed.userId,
        inGame: feed.inGame,
        stale: feed.stale,
        lastLineAt: feed.lastLineAt,
        error,
        /** Roblox client running on this PC: true / false / null = can't tell */
        roblox,
        /** still in an SCR server, by the log (inGame also needs a live log) */
        inScr: state.inGame && state.scr,
      };
    },
    getFeed() {
      return snapshot(state, { logFile: file, mtimeMs, roblox: robloxNow() });
    },
  };
  return watcher;
}

/** why the companion is waiting rather than live, in a few words */
export function waitingReason(st) {
  if (st.roblox === false || (st.roblox == null && st.stale)) return "Roblox closed";
  if (st.inScr) return "In SCR, log idle";
  return "Roblox open, not in SCR";
}

/** one-line, human-readable form of a watcher status (tray menu, app log) */
export function statusSummary(st) {
  switch (st.phase) {
    case "ready":
      return "In SCR - live";
    case "waiting":
      return waitingReason(st);
    case "no-log":
      return "No Roblox log found";
    case "error":
      return `Log error: ${st.error ?? "unknown"}`;
    default:
      return "Not started";
  }
}
