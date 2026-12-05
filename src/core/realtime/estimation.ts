import type { Shift } from "../generator/types.ts";
import { TURNAROUND_MIN } from "../generator/buildShift.ts";
import { clockDelta, ukNow, ukParse } from "./clock.ts";
import type { LiveShift, SiteService } from "./types.ts";

// ---------- estimation for pending legs ----------

/** minutes between legs assumed in real-time mode — same as the planner */
export const RT_TURNAROUND_MIN = TURNAROUND_MIN;
/** lead time before the first leg while waiting for the player to sign on */
export const RT_SIGNON_LEAD_MIN = 3;

/** best known "minutes since UK midnight" when a live/done leg ended */
function knownEnd(service: SiteService): number | null {
  for (let i = service.calls.length - 1; i >= 0; i--) {
    const c = service.calls[i];
    const t = c.arrived ?? c.departed ?? c.estimated ?? c.scheduled;
    if (t) return ukParse(t);
  }
  return null;
}

/**
 * Estimated departure time (minutes since UK midnight) for every leg, given
 * what actually happened so far. Live/done legs report their real times;
 * pending legs chain estimates from the last known point (or from "now"
 * while waiting to start).
 */
export function estimateLegStarts(
  shift: Shift,
  live: LiveShift,
  nowUkMin = ukNow(),
): number[] {
  const starts: number[] = new Array(shift.legs.length).fill(0);
  let anchor: number | null = null; // end of the previous leg

  for (let i = 0; i < shift.legs.length; i++) {
    const l = live.legs[i];
    const first = l.service?.calls[0];
    const realStart = first
      ? (first.departed ?? first.arrived ?? first.estimated ?? first.scheduled)
      : null;

    if (l.status !== "pending" && l.service && realStart != null) {
      starts[i] = ukParse(realStart);
      anchor = knownEnd(l.service) ?? starts[i] + shift.legs[i].durationMin;
    } else {
      let est: number =
        anchor == null ? nowUkMin + RT_SIGNON_LEAD_MIN : anchor + RT_TURNAROUND_MIN;
      // never estimate a departure in the past
      if (clockDelta(est, nowUkMin) > 0) est = nowUkMin;
      starts[i] = est;
      anchor = est + shift.legs[i].durationMin;
    }
  }
  return starts;
}
