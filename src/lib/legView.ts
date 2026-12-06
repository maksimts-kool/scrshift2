import ElectricBoltRoundedIcon from "@mui/icons-material/ElectricBoltRounded";
import EvStationRoundedIcon from "@mui/icons-material/EvStationRounded";
import LocalGasStationRoundedIcon from "@mui/icons-material/LocalGasStationRounded";
import type { SvgIconComponent } from "@mui/icons-material";
import type { ShiftLeg, Train } from "../types";
import {
  ukFormat,
  ukMinutesExact,
  ukParse,
  type LegLiveStatus,
  type SiteService,
} from "./realtime";
import { fmtOffset, fmtSite } from "./format";

/** Icon, colour + label per traction type, used for the roster and legend. */
export const TRACTION: Record<
  Train["traction"],
  { label: string; color: string; Icon: SvgIconComponent }
> = {
  electric: { label: "Electric", color: "#0288d1", Icon: ElectricBoltRoundedIcon },
  diesel: { label: "Diesel", color: "#ed6c02", Icon: LocalGasStationRoundedIcon },
  bimode: { label: "Bi-mode", color: "#9333ea", Icon: EvStationRoundedIcon },
};

export interface LegRt {
  status: LegLiveStatus;
  service: SiteService | null;
  /** estimated/actual departure, minutes since UK midnight */
  startMin: number;
}

export interface StopDetail {
  kind: "time" | "delay" | "platform" | "dispatcher";
  text: string;
}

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
  details: StopDetail[];
  notes: string[];
  /** live only: planned time and actual departure (UK minutes), to place a moving train */
  schedMin?: number | null;
  departedMin?: number | null;
}

export function resolveLegTimes(leg: ShiftLeg, rt?: LegRt) {
  const live = rt?.service ?? null;
  let depart: string;
  let arrive: string;
  let departColor: string | undefined;
  let arriveColor: string | undefined;

  if (rt) {
    const first = live?.calls[0];
    const last = live ? live.calls[live.calls.length - 1] : null;
    const dep = fmtSite(first?.departed ?? first?.arrived ?? null);
    const arrActual = fmtSite(last?.arrived ?? null);
    const arr = arrActual ?? last?.estimated ?? last?.scheduled ?? null;
    depart = dep ?? ukFormat(rt.startMin);
    arrive = (live ? arr : null) ?? ukFormat(rt.startMin + leg.durationMin);
    if (rt.status !== "pending") {
      departColor = dep != null ? "info.main" : "success.main";
      arriveColor =
        arrActual != null ? "info.main" : last?.estimated != null ? "warning.main" : "success.main";
    }
  } else {
    depart = fmtOffset(leg.departOffsetMin);
    arrive = fmtOffset(leg.departOffsetMin + leg.durationMin);
  }

  return { depart, arrive, departColor, arriveColor };
}

/**
 * A live (log-fed) call as a timeline row. Colour code: green = still to come
 * (on time), orange = still to come but late, blue = already passed.
 */
export function liveStopRow(service: SiteService, index: number): StopRow {
  const c = service.calls[index];
  const actual = fmtSite(c.departed ?? c.arrived);
  const shown = actual ?? c.estimated ?? c.scheduled ?? "—";
  const details: StopDetail[] = [];
  if (c.arrived && fmtSite(c.arrived) !== shown) {
    details.push({ kind: "time", text: `arr ${fmtSite(c.arrived)}` });
  }
  if (c.departed && fmtSite(c.departed) !== shown) {
    details.push({ kind: "time", text: `dep ${fmtSite(c.departed)}` });
  }
  if (c.delayMin > 0) {
    details.push({ kind: "delay", text: `+${c.delayMin} min` });
  }
  if (c.platform) {
    details.push({ kind: "platform", text: `Plat. ${c.platform}` });
  }
  if (c.dispatcher) {
    details.push({ kind: "dispatcher", text: c.dispatcher });
  }
  return {
    time: shown,
    timeColor:
      actual != null ? "info.main" : c.estimated != null ? "warning.main" : "success.main",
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
