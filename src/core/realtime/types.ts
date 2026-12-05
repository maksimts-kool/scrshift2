/**
 * Types for real-time mode. The SCR Shift Helper (helper/src-tauri/src/roblox/)
 * finds the newest Roblox client log, watches it and hands over its new lines;
 * parser.ts folds those lines into per-train journeys and station boards (a
 * LogFeed); matching.ts picks the player's train out of the feed and lays it
 * over the generated shift.
 */

// ---------- the helper's API (helper/src-tauri/src/api/routes.rs) ----------

/** what the helper's log watcher reports (`GET /api/status`, the `status` event) */
export interface WatcherStatus {
  /** the watcher is running (it always is while the helper runs) */
  watching: boolean;
  /** Roblox log being read, null until one is found */
  logFile: string | null;
  /** folders searched for logs (shown when none is found) */
  logDirs: string[];
  /** last modification of the log file, ms since the epoch */
  mtimeMs: number | null;
  /** Roblox client running on this PC: true / false / null = can't tell */
  roblox: boolean | null;
  error: string | null;
  /**
   * bumped whenever the watcher starts over (a newer log file, or the file
   * truncated in place): lines from an older generation no longer apply
   */
  generation: number;
  /** in an SCR server by the helper's own reading (the site works it out itself) */
  inScr?: boolean;
}

/** a batch of relevant log lines (`GET /api/lines`, the `lines` event) */
export interface LogLines {
  generation: number;
  logFile: string | null;
  /**
   * position of the first line among all relevant lines of this generation,
   * so a reader can drop lines it already has and notice ones it missed
   */
  from: number;
  lines: string[];
}

// ---------- status as the UI shows it ----------

export type RtPhase = "stopped" | "no-log" | "waiting" | "ready" | "error";

export interface RtStatus {
  phase: RtPhase;
  logFile: string | null;
  logDirs: string[];
  /** Roblox user id of whoever is signed in to the game client */
  userId: number | null;
  inGame: boolean;
  /** log untouched for minutes — Roblox is probably closed */
  stale: boolean;
  lastLineAt: string | null;
  error: string | null;
  /** Roblox client running on this PC (null = can't tell) */
  roblox: boolean | null;
  /** in an SCR server by the log, even if the log has gone quiet */
  inScr: boolean;
  /** one-line status, a few words */
  summary: string;
}

// ---------- parsed log ----------

export type LogEventKind = "approaching" | "at" | "departed";

/** one announcement-derived fact about a train, ISO UTC time */
export interface LogTrainEvent {
  at: string;
  kind: LogEventKind;
  station: string | null;
}

/** one train's run towards one destination (split on reversal/new destination) */
export interface LogJourney {
  id: string;
  trainId: string;
  destination: string | null;
  /** operator letter from "TrainTo<letter>" (M = Metro, C = Connect, …) */
  operator: string | null;
  callingAt: string[] | null;
  nextStation: string | null;
  terminus: string | null;
  events: LogTrainEvent[];
  firstAt: string;
  lastAt: string;
}

export type LogBoardKind =
  | "departure"
  | "alteration"
  | "cancelled"
  | "delayed"
  | "passing"
  | "terminating"
  | "other";

/** a platform announcement — only played for stations near the player */
export interface LogBoard {
  at: string;
  station: string;
  kind: LogBoardKind;
  platform: string | null;
  /** scheduled departure "HH:MM" (UK) */
  time: string | null;
  operator: string | null;
  destination: string | null;
  via: string | null;
  callingAt: string[];
  cars: number | null;
  reason: string | null;
  raw: string;
}

export interface LogFeed {
  logFile: string | null;
  inGame: boolean;
  stale: boolean;
  placeId: number | null;
  userId: number | null;
  lastLineAt: string | null;
  capturedAt: string;
  trains: LogJourney[];
  boards: LogBoard[];
}

// ---------- a service as the timeline renders it ----------

export interface SiteCall {
  station: string;
  platform: string | null;
  /** planned "HH:MM" */
  scheduled: string | null;
  /** live estimate "HH:MM" when running late */
  estimated: string | null;
  arrived: string | null; // "HH:MM:SS"
  departed: string | null;
  delayMin: number;
  dispatcher: string | null;
  notes: string[];
  state: "passed" | "current" | "future";
}

export interface SiteService {
  /** log journey this service was built from (stable across polls) */
  trainId?: string | null;
  headcode: string | null;
  operator: string | null;
  routeCode: string | null;
  origin: string | null;
  destination: string | null;
  train: string | null;
  unit: string | null;
  speedMph: number | null;
  status: string | null;
  nextStation: string | null;
  notices: string[];
  enRouteTo: string | null;
  calls: SiteCall[];
}

export type Activity = {
  capturedAt: string;
} & (
  | { state: "offline" | "unknown" }
  | { state: "other-role"; role: string; description: string }
  | {
      state: "driving";
      service: SiteService;
      /** the live leg's train was misidentified: swap this service in, don't close the leg */
      relock?: boolean;
    }
);

// ---------- live shift tracking ----------

export type LegLiveStatus = "pending" | "live" | "done";

export interface LegLive {
  status: LegLiveStatus;
  /** last snapshot for this leg (live keeps updating, done is frozen) */
  service: SiteService | null;
}

export interface LiveShift {
  legs: LegLive[];
  /** service being driven that matches no expected leg (strict mode warning) */
  offPlan: SiteService | null;
  /** activity state when not driving, for the status banner */
  idleState: "offline" | "unknown" | "other-role" | null;
  idleDescription: string | null;
}
