import type { RoutesData, Shift } from "../types";
import { buildShift, type LegRef } from "./generator.ts";
import type { LiveShift } from "./realtime.ts";

/**
 * A shift's id is its legs in order: route number, plus "r" when driven
 * destination → origin. R112 forward, R037 back, R039 forward:
 *
 *   112-037r-039
 *
 * Everything else (calling points, timings, roster) comes back from the route
 * data, so the id is short, readable, and works on any device.
 */
export function shiftId(shift: Shift): string {
  return shift.legs.map((l) => l.route.code.replace(/^R/, "") + (l.reversed ? "r" : "")).join("-");
}

export function parseShiftId(id: string): LegRef[] | null {
  const parts = id.toLowerCase().split("-");
  const refs: LegRef[] = [];
  for (const p of parts) {
    const m = p.match(/^r?(\d{1,4})(r?)$/);
    if (!m) return null;
    refs.push({ code: `R${m[1].padStart(3, "0")}`, reversed: m[2] === "r" });
  }
  return refs;
}

/** the shift an id names, or null if it's malformed or no longer valid */
export function shiftFromId(data: RoutesData, id: string, train: string | null): Shift | null {
  const refs = parseShiftId(id);
  return refs ? buildShift(data, refs, train) : null;
}

// ---------- real-time progress, kept per shift id ----------

const LIVE_KEY = "scrshift:live";
/** how many shifts' progress to keep (most recent first) */
const LIVE_KEEP = 10;

interface StoredLive {
  id: string;
  live: LiveShift;
}

function readStore(): StoredLive[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(LIVE_KEY) ?? "[]");
    return Array.isArray(v) ? (v as StoredLive[]) : [];
  } catch {
    return [];
  }
}

/** real-time progress saved for this shift, if its leg count still matches */
export function loadLive(id: string, legs: number): LiveShift | null {
  const hit = readStore().find((e) => e.id === id)?.live;
  return hit && Array.isArray(hit.legs) && hit.legs.length === legs ? hit : null;
}

/** save progress (null forgets it, e.g. when the same id is generated afresh) */
export function saveLive(id: string, live: LiveShift | null): void {
  const rest = readStore().filter((e) => e.id !== id);
  const next = live ? [{ id, live }, ...rest] : rest;
  try {
    localStorage.setItem(LIVE_KEY, JSON.stringify(next.slice(0, LIVE_KEEP)));
  } catch {
    // storage full or blocked (private mode): progress just won't survive a reload
  }
}
