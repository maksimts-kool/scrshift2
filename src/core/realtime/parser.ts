// Real-time source: the Roblox client's own log file.
//
// The official SCR Hub site shut down in October 2026. What's left is SCR's
// client scripts printing every announcement they play to the output log,
// which Roblox mirrors to disk:
//
//   ... [FLog::CreatorOutput] Playing onboard announcement on {guid}: Approaching/Bodin/./MindTheGap
//   ... [FLog::CreatorOutput] Playing onboard announcement on {guid}: ThisIs/Beechley/./TrainFor/Stepford Bay/./NextStation/Cadoxton
//   ... [FLog::CreatorOutput] Playing onboard announcement on {guid}: TrainToM/Stepford Bay/./CallingAt/Cadoxton/,/And/Stepford Bay/./NextStation/Cadoxton
//   ... [FLog::CreatorOutput] Playing station announcement on Beechley: Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay/./CallingAt/,/Cadoxton/,/And/Stepford Bay/./3Car
//
// Onboard announcements arrive for EVERY train in the server, keyed by a
// per-train GUID that stays stable; station announcements only for stations
// near the local player (that's what makes them a "where am I" signal). The
// log never says which train is the player's — matching.ts picks it by
// matching the planned leg. The SCR Shift Helper (helper/src-tauri/src/roblox/)
// finds and watches the file; this module parses its lines and folds them
// into per-train journeys + station boards. Pure: no I/O.

import type {
  LogBoard,
  LogBoardKind,
  LogFeed,
  LogJourney,
  LogTrainEvent,
  RtPhase,
  RtStatus,
  WatcherStatus,
} from "./types.ts";

/** SCR's main place; any place that prints [SCR_SETUP] counts too */
export const SCR_PLACE_ID = 696347899;
/** keep this much history in memory / in the feed */
const KEEP_MS = 4 * 60 * 60 * 1000;
/** a train silent this long, or a destination change, starts a new journey */
const JOURNEY_GAP_MS = 30 * 60 * 1000;
/** log untouched this long = Roblox probably closed */
export const STALE_MS = 3 * 60 * 1000;

// ---------- line + announcement parsing ----------

const LINE_RE =
  /^(?:info: Roblox: )?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z),[^[]*\[FLog::(\w+)\]\s?(.*)$/;

/** split "A/./B/,/C" into tokens, keeping "." and "," as separators */
const tokens = (s: string): string[] =>
  s
    .split("/")
    .map((t) => t.trim())
    .filter(Boolean);

const isSep = (t: string) => t === "." || t === ",";

/** "CallingAt/,/A/,/B/,/And/C/." -> ["A","B","C"] */
function listAfter(toks: string[], key: string): string[] | null {
  const i = toks.indexOf(key);
  if (i < 0) return null;
  const out: string[] = [];
  for (let j = i + 1; j < toks.length; j++) {
    const t = toks[j];
    if (t === ".") break;
    if (t === "," || t === "And" || t === "Only") continue;
    out.push(t);
  }
  return out;
}

function after(toks: string[], key: string): string | null {
  const i = toks.indexOf(key);
  if (i < 0) return null;
  for (let j = i + 1; j < toks.length; j++) if (!isSep(toks[j])) return toks[j];
  return null;
}

export interface OnboardInfo {
  kind: "approaching" | "at" | "departed" | "other";
  station: string | null;
  destination: string | null;
  nextStation: string | null;
  callingAt: string[] | null;
  operator: string | null;
  terminates: boolean;
}

/**
 * Onboard announcement -> what it tells us about that train.
 * kind: approaching (about to arrive at `station`), at (standing at
 * `station`), departed (just left its current station), other.
 */
export function parseOnboard(text: string): OnboardInfo {
  const t = tokens(text);
  const out: OnboardInfo = {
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
function timeAfter(toks: string[], keys: string[]): string | null {
  const i = toks.findIndex((x) => keys.includes(x));
  if (i < 0) return null;
  const nums: number[] = [];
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

/** Station (platform) announcement -> one departure-board fact (without its time stamp). */
export function parseStation(station: string, text: string): Omit<LogBoard, "at"> {
  const t = tokens(text);
  let kind: LogBoardKind = "other";
  if (t.includes("PlatformAlteration")) kind = "alteration";
  else if (t.some((x) => /Cancel/i.test(x))) kind = "cancelled";
  else if (t.some((x) => /Delay|Late/i.test(x))) kind = "delayed";
  else if (t.includes("DoesNotStop")) kind = "passing";
  else if (t.some((x) => /^TerminatesHere/.test(x))) kind = "terminating";
  else if (t.includes("CallingAt") || t.includes("ForThe")) kind = "departure";

  let platform: string | null = null;
  const now = after(t, "NowDepartFrom");
  const platTok =
    (now && now.startsWith("Platform") ? now : null) ??
    t.find((x) => /^Platform[0-9A-Z]+$/.test(x) && x !== "PlatformAlteration");
  if (platTok) platform = platTok.slice("Platform".length);

  let operator: string | null = null;
  let destination: string | null = null;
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

export type LogEvent =
  | ({ type: "onboard"; at: string; trainId: string } & OnboardInfo)
  | ({ type: "station"; at: string } & Omit<LogBoard, "at">)
  | { type: "join"; at: string; placeId: number }
  | { type: "user"; at: string; placeId: number; userId: number }
  | { type: "scr"; at: string }
  | { type: "leave"; at: string };

/**
 * One raw log line -> a typed event, or null for anything we don't use.
 * Lines are `ISO,elapsed,thread,level[,Severity] [FLog::Channel] message`;
 * Sober's own copy prefixes them with "info: Roblox: ".
 */
export function parseLogLine(line: string): LogEvent | null {
  const m = line.match(LINE_RE);
  if (!m) return null;
  const [, at, channel, msg] = m;
  let r: RegExpMatchArray | null;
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

// ---------- folding events into journeys ----------

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export interface LogState {
  inGame: boolean;
  scr: boolean;
  placeId: number | null;
  userId: number | null;
  lastLineAt: string | null;
  /** guid -> journeys, oldest first */
  trains: Map<string, LogJourney[]>;
  boards: LogBoard[];
}

export function createLogState(): LogState {
  return {
    inGame: false,
    scr: false,
    placeId: null,
    userId: null,
    lastLineAt: null,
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
function departedFrom(journeys: LogJourney[]): string | null {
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

function newJourney(trainId: string, at: string): LogJourney {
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

function applyOnboard(state: LogState, e: Extract<LogEvent, { type: "onboard" }>) {
  const list = state.trains.get(e.trainId) ?? [];
  state.trains.set(e.trainId, list);
  let cur: LogJourney | undefined = list[list.length - 1];
  const prevStation = departedFrom(list);

  const reachedTerminus =
    cur?.terminus != null && cur.events.some((x) => norm(x.station) === norm(cur!.terminus));
  const fresh =
    !cur ||
    Date.parse(e.at) - Date.parse(cur.lastAt) > JOURNEY_GAP_MS ||
    (e.destination && cur.destination && norm(e.destination) !== norm(cur.destination)) ||
    (reachedTerminus &&
      !(e.station && norm(e.station) === norm(cur.terminus)) &&
      !(e.destination && norm(e.destination) === norm(cur.destination)));
  if (fresh || !cur) {
    cur = newJourney(e.trainId, e.at);
    list.push(cur);
  }

  if (e.destination) cur.destination = e.destination;
  if (e.operator) cur.operator = e.operator;
  if (e.callingAt?.length) cur.callingAt = e.callingAt;
  if (e.nextStation) cur.nextStation = e.nextStation;
  if (e.terminates && e.station) cur.terminus = e.station;
  if (
    e.kind === "approaching" &&
    e.station &&
    cur.destination &&
    norm(e.station) === norm(cur.destination)
  ) {
    cur.terminus = e.station;
  }
  if (e.kind !== "other") {
    const station = e.kind === "departed" ? prevStation : e.station;
    const ev: LogTrainEvent = { at: e.at, kind: e.kind, station };
    cur.events.push(ev);
    if (cur.events.length > 300) cur.events.shift();
  }
  cur.lastAt = e.at;
}

/** fold one parsed event into the state (mutates) */
export function applyEvent(state: LogState, e: LogEvent): void {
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

/** parse and fold a batch of raw log lines (mutates) */
export function applyLines(state: LogState, lines: readonly string[]): void {
  for (const line of lines) {
    const e = parseLogLine(line);
    if (e) applyEvent(state, e);
  }
}

function prune(state: LogState, nowMs: number) {
  const cutoff = nowMs - KEEP_MS;
  for (const [id, list] of state.trains) {
    const kept = list.filter((j) => Date.parse(j.lastAt) >= cutoff);
    if (kept.length) state.trains.set(id, kept);
    else state.trains.delete(id);
  }
  state.boards = state.boards.filter((b) => Date.parse(b.at) >= cutoff);
}

export interface SnapshotOptions {
  logFile?: string | null;
  /** log file's last modification, ms since the epoch */
  mtimeMs?: number | null;
  nowMs?: number;
  /** Roblox client running: true / false / null = can't tell */
  roblox?: boolean | null;
}

/** the feed matching.ts consumes */
export function snapshot(
  state: LogState,
  { logFile = null, mtimeMs = null, nowMs = Date.now(), roblox = null }: SnapshotOptions = {},
): LogFeed {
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

// ---------- status ----------

/** why the watcher is waiting rather than live, in a few words */
export function waitingReason(st: Pick<RtStatus, "roblox" | "stale" | "inScr">): string {
  if (st.roblox === false || (st.roblox == null && st.stale)) return "Roblox closed";
  if (st.inScr) return "In SCR, log idle";
  return "Roblox open, not in SCR";
}

/** one-line, human-readable form of a status */
export function statusSummary(
  st: Pick<RtStatus, "phase" | "roblox" | "stale" | "inScr" | "error">,
): string {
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

/** the UI status: what the native watcher says plus what the log tells */
export function rtStatusFrom(watcher: WatcherStatus, state: LogState, nowMs = Date.now()): RtStatus {
  const feed = snapshot(state, {
    logFile: watcher.logFile,
    mtimeMs: watcher.mtimeMs,
    roblox: watcher.roblox,
    nowMs,
  });
  let phase: RtPhase = "stopped";
  if (watcher.watching) {
    if (watcher.error) phase = "error";
    else if (!watcher.logFile) phase = "no-log";
    else if (!feed.inGame) phase = "waiting";
    else phase = "ready";
  }
  const st = {
    phase,
    logFile: watcher.logFile,
    logDirs: watcher.logDirs,
    userId: feed.userId,
    inGame: feed.inGame,
    stale: feed.stale,
    lastLineAt: feed.lastLineAt,
    error: watcher.error,
    roblox: watcher.roblox,
    inScr: state.inGame && state.scr,
  };
  return { ...st, summary: statusSummary(st) };
}
