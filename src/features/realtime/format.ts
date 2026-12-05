import { ukMinutesExact, ukParse } from "../../core/realtime/clock";
import type { SiteService } from "../../core/realtime/types";
import { TIME_COLORS } from "../../theme";

/** One calling point as the timeline draws it. */
export interface StopRow {
  time: string;
  timeColor: string;
  /** a recorded (not estimated) time */
  timeBold: boolean;
  station: string;
  /** passed = the train has been here, current = the train is heading here now */
  state: "passed" | "current" | "future";
  isEnd: boolean;
  details: string[];
  notes: string[];
  /** live only: planned time and actual departure (UK minutes), to place a moving train */
  schedMin?: number | null;
  departedMin?: number | null;
}

/** "12:05:30" -> "12:05" (actual times carry seconds) */
export function fmtSite(t: string | null): string | null {
  const m = t?.match(/^\d{1,2}:\d{2}/);
  return m ? m[0] : (t ?? null);
}

/**
 * A live (log-fed) call as a timeline row. Colour code: green = still to come
 * (on time), orange = still to come but late, blue = already passed.
 */
export function liveStopRow(service: SiteService, index: number): StopRow {
  const c = service.calls[index];
  const actual = fmtSite(c.departed ?? c.arrived);
  const shown = actual ?? c.estimated ?? c.scheduled ?? "—";
  const details: string[] = [];
  if (c.arrived && fmtSite(c.arrived) !== shown) details.push(`arr ${fmtSite(c.arrived)}`);
  if (c.departed && fmtSite(c.departed) !== shown) details.push(`dep ${fmtSite(c.departed)}`);
  if (c.delayMin > 0) details.push(`+${c.delayMin} min`);
  if (c.platform) details.push(`plat. ${c.platform}`);
  if (c.dispatcher) details.push(`disp. ${c.dispatcher}`);
  return {
    time: shown,
    timeColor:
      actual != null
        ? TIME_COLORS.passed
        : c.estimated != null
          ? TIME_COLORS.late
          : TIME_COLORS.upcoming,
    timeBold: actual != null,
    station: c.station,
    state: c.state,
    isEnd: index === 0 || index === service.calls.length - 1,
    details,
    notes: c.notes,
    schedMin: c.scheduled ? ukParse(c.scheduled) : null,
    departedMin: c.departed || c.arrived ? ukMinutesExact((c.departed ?? c.arrived)!) : null,
  };
}
