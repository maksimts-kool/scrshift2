import type { ShiftLeg, Shift, Train } from "../generator/types.ts";
import { clockDelta, ukClockOf, ukFormat, ukMinutesExact, ukParse } from "./clock.ts";
import type {
  Activity,
  LiveShift,
  LogBoard,
  LogFeed,
  LogJourney,
  LogTrainEvent,
  SiteCall,
  SiteService,
} from "./types.ts";

/**
 * Picking the player's train out of the log feed (parser.ts) and folding it
 * into the generated shift, one leg at a time. The log never says which train
 * is the player's, so this matches the planned leg — destination, calling
 * points, and the "near you" station boards.
 */

export function initialLiveShift(shift: Shift): LiveShift {
  return {
    legs: shift.legs.map(() => ({ status: "pending", service: null })),
    offPlan: null,
    idleState: null,
    idleDescription: null,
  };
}

const norm = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

function serviceKey(s: SiteService): string {
  return s.trainId ?? `${s.routeCode}|${norm(s.origin)}|${norm(s.destination)}`;
}

function matchesLeg(s: SiteService, shift: Shift, i: number): boolean {
  const leg = shift.legs[i];
  return (
    s.routeCode === leg.route.code &&
    norm(s.origin) === norm(leg.from) &&
    norm(s.destination) === norm(leg.to)
  );
}

/** the terminus has been reached (arrived at the final call) */
function serviceFinished(s: SiteService): boolean {
  const last = s.calls[s.calls.length - 1];
  return !!last?.arrived;
}

/**
 * Fold a fresh activity snapshot into the tracked shift state (strict
 * matching: a leg only goes live when the driven service is exactly the
 * planned route in the planned direction; anything else raises off-plan).
 */
export function advanceLiveShift(
  prev: LiveShift,
  shift: Shift,
  activity: Activity,
): LiveShift {
  const legs = prev.legs.map((l) => ({ ...l }));
  let offPlan: SiteService | null = null;
  let idleState: LiveShift["idleState"] = null;
  let idleDescription: string | null = null;

  const liveIdx = legs.findIndex((l) => l.status === "live");

  if (activity.state !== "driving") {
    // not driving: freeze any live leg (service over or player bailed)
    if (liveIdx >= 0) legs[liveIdx].status = "done";
    if (activity.state === "other-role") {
      idleState = "other-role";
      idleDescription = activity.description;
    } else {
      idleState = activity.state;
    }
    return { legs, offPlan, idleState, idleDescription };
  }

  const s = activity.service;
  const key = serviceKey(s);

  if (liveIdx >= 0 && activity.relock && matchesLeg(s, shift, liveIdx)) {
    legs[liveIdx].service = s;
    if (serviceFinished(s)) legs[liveIdx].status = "done";
    return { legs, offPlan, idleState, idleDescription };
  }

  if (liveIdx >= 0 && legs[liveIdx].service && serviceKey(legs[liveIdx].service) === key) {
    // still on the live leg — refresh its snapshot
    legs[liveIdx].service = s;
    if (serviceFinished(s)) legs[liveIdx].status = "done";
    return { legs, offPlan, idleState, idleDescription };
  }

  // driving something new: close out the previous live leg first
  if (liveIdx >= 0) legs[liveIdx].status = "done";

  // stale rebroadcast of an already-recorded service? ignore silently
  if (legs.some((l) => l.status === "done" && l.service && serviceKey(l.service) === key)) {
    return { legs, offPlan, idleState, idleDescription };
  }

  const curIdx = legs.findIndex((l) => l.status !== "done");
  if (curIdx >= 0 && matchesLeg(s, shift, curIdx)) {
    legs[curIdx].status = serviceFinished(s) ? "done" : "live";
    legs[curIdx].service = s;
  } else {
    offPlan = s; // strict mode: warn, keep the plan
  }
  return { legs, offPlan, idleState, idleDescription };
}

/**
 * Raw SCR-site rolling-stock text for the stock the player is currently (or
 * was most recently) driving — the live leg first, then an off-plan service,
 * then the last leg that recorded one. Null when nothing has been driven yet.
 * The caller matches this against the shift roster to lock the train chip.
 */
export function liveTrainText(live: LiveShift): string | null {
  const liveLeg = live.legs.find((l) => l.status === "live");
  if (liveLeg?.service?.train) return liveLeg.service.train;
  if (live.offPlan?.train) return live.offPlan.train;
  for (let i = live.legs.length - 1; i >= 0; i--) {
    const t = live.legs[i].service?.train;
    if (t) return t;
  }
  return null;
}

const classDigits = (s: string): string | null => s.match(/\d+/)?.[0] ?? null;

/**
 * Match the SCR-site rolling-stock text (e.g. "Class 350") to a roster
 * Train.name so real-time mode can lock the chip to the train being driven.
 * Prefers an exact name, then the class number; single/double variants only
 * resolve when the site text names one — otherwise there's nothing to pin, so
 * null (the roster stays tappable rather than guessing the wrong variant).
 */
export function matchRosterTrain(siteTrain: string | null, roster: Train[]): string | null {
  if (!siteTrain) return null;
  const lower = siteTrain.toLowerCase();
  const exact = roster.find((t) => t.name.toLowerCase() === lower);
  if (exact) return exact.name;
  const num = classDigits(siteTrain);
  if (!num) return null;
  const sameClass = roster.filter((t) => classDigits(t.class) === num);
  if (sameClass.length === 1) return sameClass[0].name;
  if (sameClass.length > 1) {
    if (/\b(double|2x|two)\b/i.test(siteTrain))
      return sameClass.find((t) => t.variant === "double")?.name ?? null;
    if (/\b(single|1x|one)\b/i.test(siteTrain))
      return sameClass.find((t) => t.variant === "single")?.name ?? null;
  }
  return null;
}

// ---------- picking the player's train out of the log feed ----------

/** wiki and game names mostly agree; fall back to containment ("Airport Terminal 2" ~ "Terminal 2") */
function sameStation(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = norm(a);
  const y = norm(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}

function stopIndex(leg: ShiftLeg, station: string | null): number {
  if (!station) return -1;
  const n = norm(station);
  const exact = leg.calls.findIndex((c) => norm(c.name) === n);
  return exact >= 0 ? exact : leg.calls.findIndex((c) => sameStation(c.name, station));
}

/** some station announcement "near you" at one of this journey's stops, around the same time */
function nearPlayer(j: LogJourney, boards: LogBoard[]): boolean {
  return j.events.some(
    (e) =>
      e.station &&
      boards.some(
        (b) =>
          sameStation(b.station, e.station) &&
          Math.abs(Date.parse(b.at) - Date.parse(e.at)) <= 5 * 60_000,
      ),
  );
}

/**
 * How well a journey fits a planned leg; 0 = it can't be this leg. Needs an
 * announced destination equal to the leg's terminus — trains far from the
 * player only ever log "Approaching …", while the destination calls ("This
 * is …, this train is for …" / "This train is for …") only show up for
 * trains near the player, so this alone rules out most strangers — and the
 * stops it has announced to be the leg's calling points in order (one name
 * mismatch is tolerated, in case wiki and game spell a station differently).
 * Bonuses for starting at the leg's origin and for station boards near the
 * player — the tie-breaker when two players run the same route at once.
 */
export function journeyFitsLeg(j: LogJourney, leg: ShiftLeg, boards: LogBoard[] = []): number {
  if (!j.destination || !sameStation(j.destination, leg.to)) return 0;
  if (j.terminus && !sameStation(j.terminus, leg.to)) return 0;

  const seen = new Set<number>();
  let unmatched = 0;
  let last = -1;
  for (const e of j.events) {
    if (!e.station) continue;
    const i = stopIndex(leg, e.station);
    if (i < 0) {
      unmatched++;
      continue;
    }
    // "departed" names the stop it left, which can trail an early approach
    if (e.kind !== "departed") {
      if (i < last) return 0;
      last = i;
    }
    seen.add(i);
  }
  for (const name of [j.nextStation, ...(j.callingAt ?? [])]) {
    if (name && stopIndex(leg, name) < 0) unmatched++;
  }
  const matched = seen.size;
  if (unmatched > 1 || (unmatched === 1 && matched === 0)) return 0;
  return (
    4 +
    matched +
    (seen.has(0) ? 2 : 0) +
    (nearPlayer(j, boards) ? 3 : 0)
  );
}

/**
 * The board line for this service at a station, nearest in time to `ref`.
 * Cancellations are skipped: SCR announces timetable slots nobody took as
 * cancelled ("…has been cancelled, due to traincrew unavailable"), and a
 * service the player is actually driving is by definition running — those
 * lines belong to neighbouring slots to the same destination.
 */
const SERVICE_BOARDS: ReadonlySet<LogBoard["kind"]> = new Set(["departure", "alteration", "delayed"]);

function boardFor(
  boards: LogBoard[],
  station: string,
  dest: string,
  refMs: number,
): LogBoard | null {
  let best: LogBoard | null = null;
  let bestGap = Infinity;
  for (const b of boards) {
    if (!SERVICE_BOARDS.has(b.kind)) continue;
    if (!sameStation(b.station, station) || !sameStation(b.destination, dest)) continue;
    const gap = Math.abs(Date.parse(b.at) - refMs);
    if (gap > 30 * 60_000) continue;
    if (gap < bestGap || (gap === bestGap && b.kind === "alteration")) {
      best = b;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * Turn a log journey into the SiteService shape the timeline renders, laid
 * over the planned leg's calling points. Arrival = the "This is …" call
 * (doors open), else the "Approaching …" call; departure = the "This train
 * is for …" call made after leaving. Scheduled times come from the station
 * boards (origin board + the leg's offsets, a stop's own board wins); with
 * no board heard they're anchored on the first real time instead.
 */
export function serviceFromJourney(
  leg: ShiftLeg,
  j: LogJourney,
  boards: LogBoard[] = [],
): SiteService {
  const n = leg.calls.length;
  const at: (string | null)[] = new Array(n).fill(null);
  const appr: (string | null)[] = new Array(n).fill(null);
  const dep: (string | null)[] = new Array(n).fill(null);
  let lastEv: LogTrainEvent | null = null;
  for (const e of j.events) {
    const i = stopIndex(leg, e.station);
    if (i < 0) continue;
    lastEv = e;
    if (e.kind === "at") at[i] ??= e.at;
    else if (e.kind === "approaching") appr[i] ??= e.at;
    else dep[i] = e.at;
  }

  // where the train is: furthest stop it stood at or left
  let pos = -1;
  for (let i = 0; i < n; i++) if (at[i] || dep[i]) pos = i;
  // the stop being approached counts once it has actually left `pos`
  let approaching = -1;
  for (let i = n - 1; i > pos; i--) {
    if (appr[i]) {
      approaching = i;
      break;
    }
  }
  if (approaching >= 0 && pos >= 0 && !dep[pos]) approaching = -1;
  const state = (i: number): SiteCall["state"] => {
    if (i < pos) return "passed";
    if (i === pos) return dep[pos] || (i === n - 1 && at[i]) ? "passed" : "current";
    if (i === approaching) return "current";
    if (approaching >= 0 && i < approaching) return "passed";
    return "future";
  };

  // planned times: boards, else anchored on the first real time
  const ref = Date.parse(j.firstAt);
  const originBoard = boardFor(boards, leg.from, leg.to, ref);
  let base: number | null = originBoard?.time ? ukParse(originBoard.time) : null;
  if (base == null) {
    for (let i = 0; i < n && base == null; i++) {
      const t = dep[i] ?? at[i];
      if (t) base = Math.floor(ukMinutesExact(ukClockOf(t))) - leg.calls[i].minutesIntoLeg;
    }
  }

  const notices: string[] = [];
  let delay = 0;
  const calls: SiteCall[] = leg.calls.map((c, i) => {
    const st = state(i);
    const eventAt = dep[i] ?? at[i] ?? appr[i];
    const board = boardFor(boards, c.name, leg.to, eventAt ? Date.parse(eventAt) : ref);
    const scheduled =
      board?.time ?? (base != null ? ukFormat(base + c.minutesIntoLeg) : null);
    // an "Approaching" call fires before the train stops: it only stands in
    // for the arrival once the train is past the stop (no "This is" heard)
    const arrivedIso = st === "future" ? null : (at[i] ?? (st === "passed" && i < n - 1 ? appr[i] : null));
    const departedIso = st === "passed" ? dep[i] : null;
    const actual = departedIso ?? arrivedIso;
    if (actual && scheduled) {
      delay = Math.max(
        0,
        Math.floor(clockDelta(ukParse(scheduled), ukMinutesExact(ukClockOf(actual)))),
      );
    }
    return {
      station: c.name,
      platform: board?.platform ?? null,
      scheduled,
      estimated:
        !actual && delay > 0 && scheduled ? ukFormat(ukParse(scheduled) + delay) : null,
      arrived: arrivedIso ? ukClockOf(arrivedIso) : null,
      departed: departedIso ? ukClockOf(departedIso) : null,
      delayMin: delay,
      dispatcher: null,
      notes: [],
      state: st,
    };
  });

  const next = calls.find((c) => c.state === "future")?.station ?? null;
  let status: string | null = null;
  if (lastEv?.station) {
    if (lastEv.kind === "approaching") status = `Approaching ${lastEv.station}`;
    else if (lastEv.kind === "at")
      status = sameStation(lastEv.station, leg.to)
        ? `Arrived at ${lastEv.station}`
        : `At ${lastEv.station}`;
    else {
      // the stop being approached can already be "current" on a short hop
      const ahead = calls.find((c) => c.state !== "passed")?.station ?? next;
      status = `Departed ${lastEv.station}${ahead ? ` — next stop ${ahead}` : ""}`;
    }
  }

  return {
    trainId: j.id,
    headcode: null,
    operator: leg.route.operator,
    routeCode: leg.route.code,
    origin: leg.from,
    destination: leg.to,
    train: null,
    unit: null,
    speedMph: null,
    status,
    nextStation: next,
    notices,
    enRouteTo: null,
    calls,
  };
}

/**
 * The player's activity, inferred from the log feed for the shift being
 * tracked: the journey already locked to the live leg (or that same train
 * reversing onto the next leg), else the best-fitting journey for the next
 * leg still to drive. "unknown" = in game, but nothing fits the plan yet.
 */
/**
 * A shift is driven in one train, so once a leg has been, the next one comes
 * from that train — it reverses at the terminus and carries on, keeping its
 * id. Other players' trains to the same terminus are only considered once the
 * shift's train has been silent this long (despawned, or the player respawned
 * in a new one).
 */
const SAME_TRAIN_MS = 5 * 60_000;

/** the train the legs before `idx` were driven in, and when its last leg began */
function shiftTrain(
  live: LiveShift,
  idx: number,
  byId: Map<string, LogJourney>,
): { trainId: string; sinceMs: number } | null {
  for (let i = idx - 1; i >= 0; i--) {
    const prev = byId.get(live.legs[i].service?.trainId ?? "");
    if (prev) return { trainId: prev.trainId, sinceMs: Date.parse(prev.firstAt) };
  }
  return null;
}

/** newest journey of `trainId` begun after `sinceMs` that fits `leg` */
function laterJourneyOf(
  feed: LogFeed,
  trainId: string,
  sinceMs: number,
  leg: ShiftLeg,
): LogJourney | null {
  const fits = feed.trains.filter(
    (j) =>
      j.trainId === trainId &&
      Date.parse(j.firstAt) > sinceMs &&
      journeyFitsLeg(j, leg, feed.boards) > 0,
  );
  return fits.at(-1) ?? null;
}

export function activityFromFeed(feed: LogFeed, shift: Shift, live: LiveShift): Activity {
  const capturedAt = feed.capturedAt;
  if (!feed.inGame) return { state: "offline", capturedAt };
  const driving = (service: SiteService, relock = false): Activity => ({
    state: "driving",
    service,
    capturedAt,
    ...(relock && { relock }),
  });
  const byId = new Map(feed.trains.map((j) => [j.id, j]));
  const nowMs = Date.parse(capturedAt);

  const liveIdx = live.legs.findIndex((l) => l.status === "live");
  if (liveIdx >= 0) {
    const cur = byId.get(live.legs[liveIdx].service?.trainId ?? "");
    if (cur) {
      // locked onto someone else's train while the shift's own train has
      // since started this leg: switch to the right one
      const own = shiftTrain(live, liveIdx, byId);
      if (own && own.trainId !== cur.trainId) {
        const mine = laterJourneyOf(feed, own.trainId, own.sinceMs, shift.legs[liveIdx]);
        if (mine) return driving(serviceFromJourney(shift.legs[liveIdx], mine, feed.boards), true);
      }
      const nextLeg = shift.legs[liveIdx + 1];
      if (nextLeg) {
        const newer = laterJourneyOf(feed, cur.trainId, Date.parse(cur.firstAt), nextLeg);
        if (newer) return driving(serviceFromJourney(nextLeg, newer, feed.boards));
      }
      return driving(serviceFromJourney(shift.legs[liveIdx], cur, feed.boards));
    }
  }

  const curIdx = live.legs.findIndex((l) => l.status !== "done");
  if (curIdx < 0) return { state: "unknown", capturedAt };
  const leg = shift.legs[curIdx];
  const used = new Set(live.legs.map((l) => l.service?.trainId).filter(Boolean));
  // only journeys that began after the previous leg's
  const own = shiftTrain(live, curIdx, byId);
  const sinceMs = own?.sinceMs ?? -Infinity;
  // still hearing the shift's train: the next leg can only be it
  const ownHeard =
    own != null &&
    feed.trains.some(
      (j) => j.trainId === own.trainId && nowMs - Date.parse(j.lastAt) <= SAME_TRAIN_MS,
    );
  let best: LogJourney | null = null;
  let bestScore = 0;
  for (const j of feed.trains) {
    if (used.has(j.id) || Date.parse(j.firstAt) <= sinceMs) continue;
    if (ownHeard && j.trainId !== own.trainId) continue;
    // a run that already finished a while ago is history, not the player
    const finished = j.events.some((e) => e.kind === "at" && sameStation(e.station, leg.to));
    if (finished && nowMs - Date.parse(j.lastAt) > 2 * 60_000) continue;
    if (nowMs - Date.parse(j.lastAt) > 30 * 60_000) continue;
    const score = journeyFitsLeg(j, leg, feed.boards);
    if (score > bestScore || (score === bestScore && best && j.lastAt > best.lastAt)) {
      if (score > 0) {
        best = j;
        bestScore = score;
      }
    }
  }
  return best ? driving(serviceFromJourney(leg, best, feed.boards)) : { state: "unknown", capturedAt };
}
