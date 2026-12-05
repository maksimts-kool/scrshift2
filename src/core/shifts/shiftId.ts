import type { RoutesData, Shift } from "../generator/types.ts";
import { buildShift, type LegRef } from "../generator/buildShift.ts";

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
