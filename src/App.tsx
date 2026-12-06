import { useEffect, useMemo, useRef, useState } from "react";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  AppBar,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  CssBaseline,
  Link,
  Paper,
  Slider,
  Stack,
  TextField,
  ThemeProvider,
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
  Typography,
  alpha,
  createTheme,
  useMediaQuery,
} from "@mui/material";
import TrainIcon from "@mui/icons-material/Train";
import CasinoIcon from "@mui/icons-material/Casino";
import RouteIcon from "@mui/icons-material/Route";
import SwapVertIcon from "@mui/icons-material/SwapVert";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SensorsIcon from "@mui/icons-material/Sensors";
import TuneIcon from "@mui/icons-material/Tune";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CircleIcon from "@mui/icons-material/Circle";
import ScheduleIcon from "@mui/icons-material/Schedule";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import ElectricBoltIcon from "@mui/icons-material/ElectricBolt";
import LocalGasStationIcon from "@mui/icons-material/LocalGasStation";
import EvStationIcon from "@mui/icons-material/EvStation";
import type { SvgIconComponent } from "@mui/icons-material";
import rawData from "./data/routes.json";
import { routeOverrides } from "./data/route-overrides";
import { applyRouteOverrides } from "./lib/overrides";
import type { RoutesData, Shift, ShiftLeg, Train } from "./types";
import { generateShift } from "./lib/generator";
import { loadLive, saveLive, shiftFromId, shiftId } from "./lib/shiftId";
import {
  advanceLiveShift,
  estimateLegStarts,
  initialLiveShift,
  liveTrainText,
  matchRosterTrain,
  activityFromFeed,
  rtAvailable,
  rtFeed,
  rtStart,
  rtStatus,
  ukFormat,
  ukNow,
  ukNowExact,
  ukParse,
  ukMinutesExact,
  clockDelta,
  type Activity,
  type LegLiveStatus,
  type LiveShift,
  type RtStatus,
  type SiteService,
} from "./lib/realtime";

/** Off = plain planner (no clock); rt = companion-fed live. */
type Tracking = "off" | "rt";

const data = applyRouteOverrides(rawData as unknown as RoutesData, routeOverrides);
const RANDOM_OPERATOR = "__random__";

/**
 * The address bar mirrors the mode: /planner, /realtime, and once a shift is
 * generated in real time, /realtime/<shift id> (see lib/shiftId.ts), so a
 * reload or a reopened tab picks the same shift — and its progress — back up.
 * `?train=` keeps the roster pick when it isn't the shift's default.
 */
interface UrlState {
  tracking: Tracking;
  id: string | null;
  train: string | null;
}

function readUrl(): UrlState {
  const [page, id] = window.location.pathname.split("/").filter(Boolean);
  if (page !== "realtime") return { tracking: "off", id: null, train: null };
  return {
    tracking: "rt",
    id: id ? decodeURIComponent(id) : null,
    train: new URLSearchParams(window.location.search).get("train"),
  };
}

function urlFor(tracking: Tracking, shift: Shift | null, train: string | null): string {
  if (tracking === "off") return "/planner";
  if (!shift) return "/realtime";
  const q = train && train !== shift.trainRoster[0] ? `?train=${encodeURIComponent(train)}` : "";
  return `/realtime/${shiftId(shift)}${q}`;
}

/** real-time progress for a shift: what was saved for it, else a fresh start */
function liveFor(shift: Shift) {
  return loadLive(shiftId(shift), shift.legs.length) ?? initialLiveShift(shift);
}

/** the app's starting state, read from the address it was opened at */
function bootFromUrl() {
  const url = readUrl();
  const shift = url.id ? shiftFromId(data, url.id, url.train) : null;
  return {
    tracking: url.tracking,
    shift,
    live: shift ? liveFor(shift) : null,
    badLink: url.id != null && shift == null,
  };
}

/**
 * Companion downloads (native .exe / .rpm / .deb, falling back to older
 * portable archives). Looked up on GitHub Releases for the visitor's OS;
 * defaults to the releases page until resolved.
 */
const COMPANION_REPO = "maksimts-kool/scrshift2";
const COMPANION_RELEASES_URL = `https://github.com/${COMPANION_REPO}/releases`;
const isLinux =
  typeof navigator !== "undefined" &&
  /linux/i.test(navigator.userAgent) &&
  !/android/i.test(navigator.userAgent);

interface CompanionDownloadLink {
  label: string;
  url: string;
}

interface CompanionDownloads {
  osLabel: string;
  instruction: string;
  primaryUrl: string;
  links: CompanionDownloadLink[];
}

interface GhRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; browser_download_url: string }[];
}

let companionLookup: Promise<CompanionDownloadLink[] | null> | null = null;

/** newest companion installer/package links for this OS, or null if GitHub can't say */
function findCompanionDownloads(): Promise<CompanionDownloadLink[] | null> {
  companionLookup ??= fetch(`https://api.github.com/repos/${COMPANION_REPO}/releases?per_page=30`, {
    headers: { Accept: "application/vnd.github+json" },
  })
    .then((res) => (res.ok ? (res.json() as Promise<GhRelease[]>) : []))
    .then((releases) => {
      const parts = (tag: string) => tag.replace(/^companion-v/, "").split(".").map(Number);
      const newer = (a: GhRelease, b: GhRelease) => {
        const pa = parts(a.tag_name);
        const pb = parts(b.tag_name);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
          const d = (pb[i] ?? 0) - (pa[i] ?? 0);
          if (d) return d;
        }
        return 0;
      };
      for (const r of releases
        .filter((r) => /^companion-v[\d.]+$/.test(r.tag_name) && !r.draft && !r.prerelease)
        .sort(newer)) {
        if (isLinux) {
          const rpm = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-linux.*\.rpm$/i.test(x.name));
          const deb = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-linux.*\.deb$/i.test(x.name));
          if (rpm || deb) {
            const links: CompanionDownloadLink[] = [];
            if (rpm) links.push({ label: ".rpm", url: rpm.browser_download_url });
            if (deb) links.push({ label: ".deb", url: deb.browser_download_url });
            return links;
          }
          const legacy = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-linux\.tar\.gz$/i.test(x.name));
          if (legacy) return [{ label: "Download", url: legacy.browser_download_url }];
        } else {
          const setup = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-windows-setup\.exe$/i.test(x.name));
          if (setup) return [{ label: "Download .exe", url: setup.browser_download_url }];
          const portable = r.assets.find((x) => /^SCR-Companion(-v[\d.]+)?-windows\.exe$/i.test(x.name));
          if (portable) return [{ label: "Download .exe", url: portable.browser_download_url }];
          const legacy = r.assets.find((x) => /^SCR-Companion(-v[\d.]+-windows)?\.zip$/i.test(x.name));
          if (legacy) return [{ label: "Download", url: legacy.browser_download_url }];
        }
      }
      return null;
    })
    .catch(() => null);
  return companionLookup;
}

/** resolved download links for the visitor's OS */
function useCompanionDownloads(): CompanionDownloads {
  const [links, setLinks] = useState<CompanionDownloadLink[]>([
    { label: "Download", url: COMPANION_RELEASES_URL },
  ]);
  useEffect(() => {
    let alive = true;
    void findCompanionDownloads().then((found) => {
      if (alive && found?.length) setLinks(found);
    });
    return () => {
      alive = false;
    };
  }, []);
  return isLinux
    ? {
        osLabel: "Linux, for Sober",
        instruction: "Install the package and open SCR Companion — this page connects by itself.",
        primaryUrl: links[0]?.url ?? COMPANION_RELEASES_URL,
        links,
      }
    : {
        osLabel: "Windows",
        instruction: "Download and run SCR Companion — this page connects by itself.",
        primaryUrl: links[0]?.url ?? COMPANION_RELEASES_URL,
        links,
      };
}

const trainByName = new Map(data.trains.map((t) => [t.name, t]));

function operatorColor(name: string): string {
  return data.operators.find((o) => o.name === name)?.color ?? "#888";
}

/** Stations you can sign on at for an operator (all origins/destinations). */
function stationsForOperator(operator: string): string[] {
  const set = new Set<string>();
  for (const r of data.routes) {
    if (operator === RANDOM_OPERATOR || r.operator === operator) {
      set.add(r.origin);
      set.add(r.destination);
    }
  }
  return [...set].sort();
}

/** planner times are offsets from sign-on, not clock times: 72 -> "+1:12" */
function fmtOffset(min: number): string {
  return `+${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
}

function fmtDuration(min: number): string {
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** "12:05:30" -> "12:05" (site actuals carry seconds) */
function fmtSite(t: string | null): string | null {
  const m = t?.match(/^\d{1,2}:\d{2}/);
  return m ? m[0] : (t ?? null);
}

/** Icon, colour + label per traction type, used for the roster and legend. */
const TRACTION: Record<Train["traction"], { label: string; color: string; Icon: SvgIconComponent }> = {
  electric: { label: "Electric", color: "#0288d1", Icon: ElectricBoltIcon },
  diesel: { label: "Diesel", color: "#ed6c02", Icon: LocalGasStationIcon },
  bimode: { label: "Bi-mode", color: "#7b1fa2", Icon: EvStationIcon },
};

function TractionIcon({ traction, sx }: { traction: Train["traction"]; sx?: object }) {
  const { Icon, color } = TRACTION[traction];
  return <Icon sx={{ fontSize: 16, color: `${color} !important`, ...sx }} />;
}

/** Numeric part of a class name so "Class 43" sorts before "Class 350". */
function classNum(name: string): number {
  const m = name.match(/\d+/);
  return m ? Number(m[0]) : 9999;
}

/** Trains this operator can run, sorted by class — for the pre-generate picker. */
function trainsForOperator(operator: string): Train[] {
  return data.trains
    .filter((t) => operator === RANDOM_OPERATOR || t.operators.includes(operator))
    .sort((a, b) => classNum(a.name) - classNum(b.name) || a.name.localeCompare(b.name));
}

/**
 * Every train legal on all legs of the shift, shown as tappable chips so the
 * driver can pick which one they'll actually run. This replaces the per-leg
 * "Stock: …" wiki sentence — the whole-shift roster is the number that matters.
 */
function TrainRoster({
  roster,
  selected,
  onSelect,
  accent,
  locked = false,
}: {
  roster: Train[];
  selected: string | null;
  onSelect: (name: string) => void;
  accent: string;
  /** real-time: highlight the driven train and stop the driver re-picking */
  locked?: boolean;
}) {
  if (roster.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        No single train can work every leg.
      </Typography>
    );
  }
  const tractions = [...new Set(roster.map((t) => t.traction))];
  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
        {locked ? (
          <SensorsIcon fontSize="small" sx={{ color: "success.main" }} />
        ) : (
          <TrainIcon fontSize="small" sx={{ color: "text.secondary" }} />
        )}
        <Typography variant="body2" color="text.secondary">
          {locked ? (
            <>
              Driving <strong>{selected}</strong>
            </>
          ) : (
            <>
              <strong>{roster.length}</strong> trains fit every leg — tap yours
            </>
          )}
        </Typography>
      </Stack>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        {roster.map((t) => {
          const on = t.name === selected;
          return (
            <Chip
              key={t.name}
              size="small"
              label={t.name}
              onClick={locked ? undefined : () => onSelect(t.name)}
              icon={
                <TractionIcon
                  traction={t.traction}
                  sx={{
                    ml: "8px !important",
                    mr: "-2px !important",
                    // on the filled accent chip the traction colour washes out
                    ...(on && { color: "#fff !important" }),
                  }}
                />
              }
              variant={on ? "filled" : "outlined"}
              sx={{
                cursor: locked ? "default" : "pointer",
                fontWeight: on ? 700 : 400,
                // locked: fade the trains you're not in so the live one stands out
                opacity: locked && !on ? 0.4 : 1,
                ...(on && { bgcolor: accent, color: "#fff" }),
              }}
            />
          );
        })}
      </Box>
      <Stack direction="row" spacing={1.5} sx={{ mt: 1, flexWrap: "wrap" }}>
        {tractions.map((tr) => (
          <Stack key={tr} direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
            <TractionIcon traction={tr} />
            <Typography variant="caption" color="text.secondary">
              {TRACTION[tr].label}
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}

/** Per-leg live payload handed down from the tracked shift state. */
interface LegRt {
  status: LegLiveStatus;
  service: SiteService | null;
  /** estimated/actual departure, minutes since UK midnight */
  startMin: number;
}

/** One calling point as the timeline draws it. */
interface StopRow {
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

/**
 * A live (log-fed) call as a timeline row. Colour code: green = still to come
 * (on time), orange = still to come but late, blue = already passed.
 */
function liveStopRow(service: SiteService, index: number): StopRow {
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

/**
 * How far the train has got from stop `from` to the next one, 0–1: time since
 * it actually left over the timetabled run between the two stops. A late
 * departure doesn't make it jump ahead, and an overrun waits just short of the
 * stop until the "Approaching" announcement moves it there.
 */
function runProgress(from: StopRow, to: StopRow, now: number): number {
  if (from.departedMin == null) return 0.5;
  const run =
    from.schedMin != null && to.schedMin != null
      ? Math.max(1, clockDelta(from.schedMin, to.schedMin))
      : 2;
  return Math.min(1, Math.max(0, clockDelta(from.departedMin, now) / run));
}

/** px from a row's top to the centre of its first text line (and its marker) */
const STOP_Y = 14;
/** width of the line column; markers and the line are centred in it */
const RAIL_W = 28;
const LINE_W = 4;
const DOT = 16;
const TRAIN_DOT = 28;

/** a box of `size` centred on the stop's point of the line, in whole pixels */
const onStop = (size: number) => ({
  position: "absolute",
  left: (RAIL_W - size) / 2,
  top: STOP_Y - size / 2,
  width: size,
  height: size,
  borderRadius: "50%",
  boxSizing: "border-box",
});

/** the train on the line; `top` overrides the default spot (on the stop itself) */
function TrainMarker({ accent, top }: { accent: string; top?: string }) {
  return (
    <Box
      sx={{
        ...onStop(TRAIN_DOT),
        // moving: glide between the once-a-second updates
        ...(top && { top, transition: "top 1s linear" }),
        bgcolor: accent,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: `0 0 0 4px ${alpha(accent, 0.25)}`,
        zIndex: 2,
      }}
    >
      <TrainIcon sx={{ fontSize: 18, color: "#fff" }} />
    </Box>
  );
}

/** where a stop sits on the line: train at the current stop, filled once reached or at the ends */
function StopMarker({ row, accent, train }: { row: StopRow; accent: string; train: boolean }) {
  if (row.state === "current" && train) return <TrainMarker accent={accent} />;
  const filled = row.state === "passed" || row.isEnd;
  // open rings get a paper fill so the line doesn't show through them
  return (
    <Box
      sx={{
        ...onStop(DOT),
        border: `${LINE_W}px solid ${accent}`,
        bgcolor: filled ? accent : "background.paper",
      }}
    />
  );
}

/**
 * Calling points on a vertical line. The stretch the train has covered is
 * drawn solid in the operator colour, the rest faded. On a live leg the train
 * sits on the stop it's at or approaching, and between two stops while it's
 * running from one to the next (departed, next stop not yet announced).
 */
function CallTimeline({
  rows,
  accent,
  train = false,
}: {
  rows: StopRow[];
  accent: string;
  /** the leg is live: draw the train */
  train?: boolean;
}) {
  const covered = (r: StopRow) => r.state !== "future";
  // running between stops: no current stop, last reached one has a stop after it
  let between = -1;
  if (train && !rows.some((r) => r.state === "current")) {
    const last = rows.findLastIndex((r) => r.state === "passed");
    if (last >= 0 && last < rows.length - 1) between = last;
  }
  // a running train creeps along its gap, so tick the clock while it does
  const [now, setNow] = useState(ukNowExact);
  useEffect(() => {
    if (between < 0) return;
    setNow(ukNowExact());
    const iv = setInterval(() => setNow(ukNowExact()), 1000);
    return () => clearInterval(iv);
  }, [between]);
  const progress = between >= 0 ? runProgress(rows[between], rows[between + 1], now) : 0;
  // the train runs from touching one dot to touching the next
  const travel = (TRAIN_DOT + DOT) / 2;
  const segment = (on: boolean) => ({
    position: "absolute",
    left: (RAIL_W - LINE_W) / 2,
    width: LINE_W,
    bgcolor: on ? accent : alpha(accent, 0.3),
  });
  return (
    <Box>
      {rows.map((r, i) => (
        <Box key={`${r.station}-${i}`} sx={{ display: "flex", gap: 1 }}>
          <Typography
            variant="body2"
            sx={{
              fontFamily: "monospace",
              width: 48,
              flexShrink: 0,
              pt: "4px",
              color: r.timeColor,
              fontWeight: r.timeBold ? 700 : 400,
            }}
          >
            {r.time}
          </Typography>
          <Box sx={{ position: "relative", width: RAIL_W, flexShrink: 0 }}>
            {i > 0 && <Box sx={{ ...segment(covered(r)), top: 0, height: STOP_Y }} />}
            {i < rows.length - 1 && i !== between && (
              <Box sx={{ ...segment(covered(rows[i + 1])), top: STOP_Y, bottom: 0 }} />
            )}
            {i === between && (
              <>
                {/* solid behind the train, faded ahead of it; the next stop's
                    dot sits one row height + STOP_Y down from this row's top */}
                <Box
                  sx={{
                    ...segment(true),
                    top: STOP_Y,
                    height: `calc(${progress} * (100% - ${2 * travel}px) + ${travel}px)`,
                    transition: "height 1s linear",
                  }}
                />
                <Box
                  sx={{
                    ...segment(false),
                    top: `calc(${progress} * (100% - ${2 * travel}px) + ${STOP_Y + travel}px)`,
                    bottom: 0,
                    transition: "top 1s linear",
                  }}
                />
                <TrainMarker
                  accent={accent}
                  top={`calc(${progress} * (100% - ${2 * travel}px) + ${STOP_Y + travel - TRAIN_DOT / 2}px)`}
                />
              </>
            )}
            <StopMarker row={r} accent={accent} train={train} />
          </Box>
          {/* the gap the train is running through opens up to fit it */}
          <Box sx={{ minWidth: 0, pt: "4px", pb: i === between ? 9 : 1.25 }}>
            <Typography
              variant="body2"
              sx={{ fontWeight: r.isEnd || r.state === "current" ? 600 : 400 }}
            >
              {r.station}
            </Typography>
            {r.details.length > 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                {r.details.join(" · ")}
              </Typography>
            )}
            {r.notes.map((n) => (
              <Typography key={n} variant="caption" sx={{ display: "block", color: "warning.main" }}>
                {n}
              </Typography>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

function LegCard({ leg, index, rt }: { leg: ShiftLeg; index: number; rt?: LegRt }) {
  const color = operatorColor(leg.route.operator);
  const live = rt?.service ?? null;

  // header times: on live/done legs each side gets the timeline colour code
  // (blue = happened, green = still to come, orange = late estimate)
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

  const statusChip =
    rt?.status === "live" ? (
      <Chip size="small" color="success" icon={<SensorsIcon />} label="LIVE" sx={{ fontWeight: 700 }} />
    ) : rt?.status === "done" ? (
      <Chip size="small" color="info" variant="outlined" icon={<CheckCircleIcon />} label="Done" />
    ) : rt ? (
      <Chip size="small" variant="outlined" label="Est." />
    ) : null;

  return (
    <Card
      variant="outlined"
      sx={{
        borderLeft: `5px solid ${color}`,
        ...(rt?.status === "live" && { borderColor: "success.main" }),
      }}
    >
      <CardContent sx={{ pb: 1, "&:last-child": { pb: 1 } }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
          <Chip size="small" label={`Leg ${index + 1}`} sx={{ bgcolor: color, color: "#fff", fontWeight: 600 }} />
          {statusChip}
          <Typography variant="h6" component="span" sx={{ fontFamily: "monospace" }}>
            {live?.headcode ? `${live.headcode} ` : ""}
            {leg.route.code}
          </Typography>
          <Typography variant="h6" component="span" sx={{ flexGrow: 1, fontWeight: 400 }}>
            {leg.from} → {leg.to}
          </Typography>
          <Typography variant="body1" sx={{ fontFamily: "monospace" }}>
            <Box component="span" sx={{ color: departColor, fontWeight: departColor ? 700 : 400 }}>
              {depart}
            </Box>
            {" → "}
            <Box component="span" sx={{ color: arriveColor, fontWeight: arriveColor ? 700 : 400 }}>
              {arrive}
            </Box>
          </Typography>
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {fmtDuration(leg.durationMin)} · {leg.calls.length} calls · {leg.route.points} pts ·{" "}
          {leg.route.xp} XP{leg.reversed ? " · reverse direction" : ""}
          {live?.unit ? ` · unit ${live.unit}` : ""}
        </Typography>
        {rt?.status === "live" && live?.status && (
          <Typography variant="body2" sx={{ mt: 0.5, color: "success.main", fontWeight: 600 }}>
            {live.status}
          </Typography>
        )}
        <Accordion
          key={rt?.status ?? "plain"}
          disableGutters
          elevation={0}
          defaultExpanded={rt?.status === "live"}
          sx={{ bgcolor: "transparent", "&:before": { display: "none" }, mt: 0.5 }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ px: 0, minHeight: 36 }}>
            <Typography variant="body2">Calling points</Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ px: 0, pt: 0 }}>
            {live ? (
              <Stack spacing={0.5}>
                {/* the "This service is running N minutes late" banner is dropped —
                    the orange times + per-call "+N min" already say it */}
                {live.notices
                  .filter((n) => !/\brunning\b.*\blate\b|\blate by\b/i.test(n))
                  .map((n) => (
                    <Typography key={n} variant="caption" sx={{ color: "warning.main" }}>
                      {n}
                    </Typography>
                  ))}
                <CallTimeline
                  rows={live.calls.map((_, i) => liveStopRow(live, i))}
                  accent={color}
                  train={rt?.status === "live"}
                />
              </Stack>
            ) : (
              <CallTimeline
                rows={leg.calls.map((call, i) => ({
                  time: rt
                    ? ukFormat(rt.startMin + call.minutesIntoLeg)
                    : fmtOffset(leg.departOffsetMin + call.minutesIntoLeg),
                  timeColor: "text.secondary",
                  timeBold: false,
                  station: call.name,
                  state: "future",
                  isEnd: i === 0 || i === leg.calls.length - 1,
                  details: [],
                  notes: [],
                }))}
                accent={color}
              />
            )}
          </AccordionDetails>
        </Accordion>
      </CardContent>
    </Card>
  );
}

/** Status strip for real-time mode: log phase, waiting/live/off-plan. */
/** nudges toward a newer companion: a newer release, or one too old to say */
function CompanionUpdateNote({ st }: { st: RtStatus }) {
  const downloads = useCompanionDownloads();
  const download = (
    <Button color="inherit" size="small" href={downloads.primaryUrl} sx={{ whiteSpace: "nowrap" }}>
      Download
    </Button>
  );
  if (!st.version) {
    return (
      <Alert severity="info" action={download}>
        Old companion version — quit it and run the new one.
      </Alert>
    );
  }
  if (st.update?.available && st.update.latest) {
    return (
      <Alert
        severity="info"
        action={
          <Button color="inherit" size="small" href={st.update.url} target="_blank" rel="noopener">
            Get it
          </Button>
        }
      >
        Companion v{st.update.latest} available (you have v{st.version}).
      </Alert>
    );
  }
  return null;
}

function RtBanner({
  st,
  error,
  shift,
  live,
  lastAct,
}: {
  st: RtStatus | null;
  error: string | null;
  shift: Shift | null;
  live: LiveShift | null;
  lastAct: Activity | null;
}) {
  if (error) {
    return (
      <Alert severity="error">
        Connection failed: {error}. Toggle Real time to retry.
      </Alert>
    );
  }
  if (!st || st.phase === "stopped") {
    return (
      <Alert severity="info" icon={<CircularProgress size={18} />}>
        Connecting to the companion…
      </Alert>
    );
  }
  if (st.phase === "no-log") {
    return (
      <Alert severity="warning">
        No Roblox log in {st.logDirs.join(", ")}. Start Roblox, or set{" "}
        <code>RT_LOG_DIR</code>.
      </Alert>
    );
  }
  if (st.phase === "error") {
    return (
      <Alert severity="error">
        Can't read the Roblox log: {st.error ?? "unknown"}. Toggle Real time to retry.
      </Alert>
    );
  }
  if (st.phase === "waiting") {
    return (
      <Alert severity="info">
        Companion ready —{" "}
        {st.roblox === false || (st.roblox == null && st.stale)
          ? "start Roblox"
          : st.inScr
            ? "in SCR, log idle"
            : "join SCR"}
        .
      </Alert>
    );
  }
  // ready
  if (!shift || !live) {
    return (
      <Alert severity="success">
        In SCR — generate a shift and drive it.
      </Alert>
    );
  }
  if (live.offPlan) {
    const s = live.offPlan;
    const idx = live.legs.findIndex((l) => l.status !== "done");
    const exp = idx >= 0 ? shift.legs[idx] : null;
    return (
      <Alert severity="warning">
        Off-plan: driving {s.routeCode} {s.origin} → {s.destination}
        {exp ? `; leg ${idx + 1} is ${exp.route.code} ${exp.from} → ${exp.to}` : ""}.
      </Alert>
    );
  }
  const liveIdx = live.legs.findIndex((l) => l.status === "live");
  if (liveIdx >= 0) {
    const s = live.legs[liveIdx].service;
    return (
      <Alert severity="success" icon={<SensorsIcon />}>
        Live on leg {liveIdx + 1}: {s?.routeCode} {s?.origin} → {s?.destination}
        {s?.status ? ` — ${s.status}` : ""}
      </Alert>
    );
  }
  const nextIdx = live.legs.findIndex((l) => l.status !== "done");
  if (nextIdx < 0) {
    return <Alert severity="success">Shift complete!</Alert>;
  }
  const nextLeg = shift.legs[nextIdx];
  const idleNote = lastAct?.state === "offline" ? " (not in SCR)" : "";
  return (
    <Alert severity="info">
      Next: leg {nextIdx + 1}, {nextLeg.route.code} {nextLeg.from} → {nextLeg.to}
      {idleNote}. Times are estimates until it starts.
    </Alert>
  );
}

/** real-time colour code for times, shown beside the shift title */
const TIME_LEGEND = [
  { label: "Upcoming", color: "success.main", Icon: ScheduleIcon },
  { label: "Late", color: "warning.main", Icon: WarningAmberIcon },
  { label: "Passed", color: "info.main", Icon: CheckCircleIcon },
];

function TimeLegend() {
  return (
    <Stack direction="row" spacing={1.5}>
      {TIME_LEGEND.map((l) => (
        <Stack key={l.label} direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
          <l.Icon sx={{ fontSize: 16, color: l.color }} />
          <Typography variant="caption" color="text.secondary">
            {l.label}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

function ShiftView({
  shift,
  selectedTrain,
  onSelectTrain,
  liveTrain,
  rt,
}: {
  shift: Shift;
  selectedTrain: string | null;
  onSelectTrain: (name: string) => void;
  /** real-time: raw SCR-site text for the train being driven, if any */
  liveTrain?: string | null;
  rt?: { live: LiveShift; starts: number[] };
}) {
  const color = operatorColor(shift.operator);
  const first = shift.legs[0];
  const last = shift.legs[shift.legs.length - 1];
  const roster = shift.trainRoster
    .map((n) => trainByName.get(n))
    .filter((t): t is Train => t != null)
    .sort((a, b) => classNum(a.name) - classNum(b.name) || a.name.localeCompare(b.name));
  // real-time: pin the roster to whatever the site says you're driving
  const lockedTrain = rt ? matchRosterTrain(liveTrain ?? null, roster) : null;
  // start, end and running late only exist in real time — the planner has no clock
  const rtEnd = rt
    ? ukFormat(rt.starts[rt.starts.length - 1] + shift.legs[shift.legs.length - 1].durationMin)
    : null;
  return (
    <Stack spacing={2}>
      <Paper sx={{ p: 3 }}>
        <Stack
          direction="row"
          spacing={1.5}
          sx={{ alignItems: "center", mb: 1, flexWrap: "wrap", gap: 1 }}
        >
          <CircleIcon sx={{ fontSize: 16, color }} />
          <Typography variant="h5" sx={{ flexGrow: 1 }}>
            {shift.operator} shift
          </Typography>
          {rt && <TimeLegend />}
        </Stack>
        <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
          {rt ? `${ukFormat(rt.starts[0])} → ${rtEnd} · ` : ""}sign on at{" "}
          <strong>{first.from}</strong>, sign off at <strong>{last.to}</strong>
          {rt ? " · UK time" : ""}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1, mb: 2.5 }}>
          <Chip label={`${shift.legs.length} legs`} />
          <Chip label={fmtDuration(shift.totalMin)} />
          <Chip label={`${shift.totalPoints} points`} />
          <Chip label={`${shift.totalXp} XP`} />
        </Stack>
        <TrainRoster
          roster={roster}
          selected={lockedTrain ?? selectedTrain}
          onSelect={onSelectTrain}
          accent={color}
          locked={lockedTrain != null}
        />
      </Paper>
      <Stack spacing={0}>
        {shift.legs.map((leg, i) => (
          <Box key={`${leg.route.code}-${i}`}>
            {i > 0 && (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  py: 0.75,
                  pl: 2,
                  color: "text.secondary",
                }}
              >
                <SwapVertIcon fontSize="small" />
                <Typography variant="body2">
                  Reverse at {leg.from}
                  {!rt && shift.turnaroundMin > 0 ? ` · ${shift.turnaroundMin} min turnaround` : ""}
                </Typography>
              </Box>
            )}
            <LegCard
              leg={leg}
              index={i}
              rt={
                rt
                  ? {
                      status: rt.live.legs[i].status,
                      service: rt.live.legs[i].service,
                      startMin: rt.starts[i],
                    }
                  : undefined
              }
            />
          </Box>
        ))}
      </Stack>
    </Stack>
  );
}

export default function App() {
  const companionDownloads = useCompanionDownloads();
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");
  const theme = useMemo(
    () =>
      createTheme({
        palette: { mode: prefersDark ? "dark" : "light", primary: { main: "#0096EE" } },
      }),
    [prefersDark],
  );

  const [boot] = useState(bootFromUrl);
  const [operator, setOperator] = useState<string>(
    boot.shift?.operator ?? data.operators[0]?.name ?? RANDOM_OPERATOR,
  );
  const [mode, setMode] = useState<"legs" | "minutes">("minutes");
  const [legsTarget, setLegsTarget] = useState(4);
  const [minutesTarget, setMinutesTarget] = useState(90);
  const [startStation, setStartStation] = useState<string | null>(null);
  const [desiredTrain, setDesiredTrain] = useState<string | null>(null);
  const [shift, setShift] = useState<Shift | null>(boot.shift);
  const [selectedTrain, setSelectedTrain] = useState<string | null>(boot.shift?.train ?? null);
  /** opened a /realtime/<id> link that no longer makes a valid shift */
  const [badLink, setBadLink] = useState(boot.badLink);

  const [tracking, setTracking] = useState<Tracking>(boot.tracking);

  // ---- real-time mode ----
  const [rtOffered, setRtOffered] = useState(false); // companion exists (dev server)
  const realtime = tracking === "rt";
  const [rtSt, setRtSt] = useState<RtStatus | null>(null);
  const [rtError, setRtError] = useState<string | null>(null);
  const [live, setLive] = useState<LiveShift | null>(boot.live);
  const [lastAct, setLastAct] = useState<Activity | null>(null);
  const [nowUk, setNowUk] = useState(() => ukNow());
  const shiftRef = useRef<Shift | null>(null);
  shiftRef.current = shift;
  const liveRef = useRef<LiveShift | null>(null);
  liveRef.current = live;

  // same-origin/configured companion (dev server, hosted companion) — a
  // local one is only probed in real-time mode (see below and onTrackingChange)
  useEffect(() => {
    void rtAvailable().then((ok) => ok && setRtOffered(true));
  }, []);

  // switched on before the companion was found — keep knocking until it's up
  useEffect(() => {
    if (!realtime || rtOffered) return;
    let cancelled = false;
    const probe = () =>
      void rtAvailable({ probeLocal: true }).then((ok) => {
        if (ok && !cancelled) setRtOffered(true);
      });
    probe(); // straight away too, for a page opened at /realtime
    const iv = setInterval(probe, 5000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [realtime, rtOffered]);

  // poll the companion while real-time mode is on
  useEffect(() => {
    if (!realtime || !rtOffered) return;
    let cancelled = false;
    setRtError(null);
    void rtStart().catch((e) => !cancelled && setRtError(String(e?.message ?? e)));
    const tick = async () => {
      try {
        const st = await rtStatus();
        if (cancelled) return;
        setRtSt(st);
        setRtError(null);
        if (st.phase === "ready" || st.phase === "waiting") {
          const feed = await rtFeed();
          if (cancelled) return;
          setNowUk(ukNow());
          const cur = shiftRef.current;
          const prev = liveRef.current;
          if (cur && prev) {
            const act = activityFromFeed(feed, cur, prev);
            setLastAct(act);
            const next = advanceLiveShift(prev, cur, act);
            liveRef.current = next;
            setLive(next);
          }
        }
      } catch (e) {
        if (!cancelled) setRtError(String((e as Error)?.message ?? e));
      }
    };
    void tick();
    const iv = setInterval(tick, 5000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [realtime, rtOffered]);

  // keep estimates fresh even without new activity
  useEffect(() => {
    if (!realtime) return;
    const iv = setInterval(() => setNowUk(ukNow()), 30_000);
    return () => clearInterval(iv);
  }, [realtime]);

  // address bar follows the state: a mode switch or a new shift is a history
  // entry, a roster pick (or the first visit's "/" → "/planner") replaces one
  const urlSynced = useRef(false);
  useEffect(() => {
    const target = urlFor(tracking, shift, selectedTrain);
    const { pathname, search } = window.location;
    if (target !== pathname + search) {
      const samePage = target.split("?")[0] === pathname;
      if (!urlSynced.current || samePage) window.history.replaceState(null, "", target);
      else window.history.pushState(null, "", target);
    }
    urlSynced.current = true;
  }, [tracking, shift, selectedTrain]);

  // back/forward: take the state from the address again
  useEffect(() => {
    const onPop = () => {
      const url = readUrl();
      const cur = shiftRef.current;
      setTracking(url.tracking);
      setRtError(null);
      setBadLink(false);
      if (url.tracking === "off") {
        setLive(null); // the planner keeps whatever shift is on screen
        return;
      }
      const next = !url.id
        ? null
        : cur && shiftId(cur) === url.id
          ? cur
          : shiftFromId(data, url.id, url.train);
      if (url.id && !next) setBadLink(true);
      setShift(next);
      setSelectedTrain(
        next && url.train && next.trainRoster.includes(url.train) ? url.train : (next?.train ?? null),
      );
      setLive(next ? liveFor(next) : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // keep real-time progress so a reload doesn't lose the legs already driven
  useEffect(() => {
    if (realtime && shift && live) saveLive(shiftId(shift), live);
  }, [realtime, shift, live]);

  const onTrackingChange = (v: Tracking) => {
    setTracking(v);
    setRtError(null);
    setLive(v === "rt" && shift ? liveFor(shift) : null);
    if (v === "rt" && !rtOffered) {
      // static deploy: the companion is a separate local server — go find it
      void rtAvailable({ probeLocal: true }).then((ok) => ok && setRtOffered(true));
    }
  };

  const randomOperator = operator === RANDOM_OPERATOR;
  const stationOptions = useMemo(() => stationsForOperator(operator), [operator]);
  const trainOptions = useMemo(() => trainsForOperator(operator), [operator]);

  const onGenerate = () => {
    // Random operator: if a train is pinned, roll only among operators that
    // actually run it, so the choice can't fight the random draw.
    let op = operator;
    if (randomOperator) {
      const t = desiredTrain ? trainByName.get(desiredTrain) : null;
      const ops = t ? data.operators.filter((o) => t.operators.includes(o.name)) : data.operators;
      const from = ops.length > 0 ? ops : data.operators;
      op = from[Math.floor(Math.random() * from.length)].name;
    }
    const next = generateShift(data, {
      operator: op,
      mode,
      target: mode === "legs" ? legsTarget : minutesTarget,
      // A specific sign-on station only makes sense with a specific operator.
      startStation: randomOperator ? null : startStation,
      train: desiredTrain,
    });
    setSelectedTrain(next?.train ?? null);
    setShift(next);
    setBadLink(false);
    // a new shift starts fresh, even if it happens to repeat an earlier id
    setLive(realtime && next ? initialLiveShift(next) : null);
  };

  const starts = useMemo(
    () => (realtime && shift && live ? estimateLegStarts(shift, live, nowUk) : null),
    [realtime, shift, live, nowUk],
  );

  const scraped = new Date(data.scrapedAt).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AppBar position="sticky" elevation={1} color="default">
        <Toolbar>
          <TrainIcon sx={{ mr: 1.5, color: "primary.main" }} />
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            SCR Virtual Shift Generator
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {data.routes.length} routes ·{" "}
            <Link href={data.source} target="_blank" rel="noreferrer">
              SCR Wiki
            </Link>{" "}
            · {scraped}
          </Typography>
        </Toolbar>
      </AppBar>
      <Container maxWidth="md" sx={{ py: 4 }}>
        <Stack spacing={3}>
          <Paper sx={{ p: 3 }}>
            <Box sx={{ mb: 2 }}>
              <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
                Mode
              </Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={tracking}
                onChange={(_, v) => v !== null && onTrackingChange(v as Tracking)}
                sx={{ mb: 0.5 }}
              >
                <ToggleButton value="off" sx={{ textTransform: "none" }}>
                  <TuneIcon sx={{ fontSize: 16, mr: 1 }} />
                  Planner
                </ToggleButton>
                <ToggleButton value="rt" sx={{ textTransform: "none" }}>
                  <SensorsIcon sx={{ fontSize: 16, mr: 1, color: realtime ? "success.main" : undefined }} />
                  Real time
                </ToggleButton>
              </ToggleButtonGroup>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                {tracking === "off"
                  ? "Timetable in minutes from sign-on."
                  : "Follows your driving from the Roblox log."}
              </Typography>
            </Box>
            <Typography variant="overline" color="text.secondary">
              Operator
            </Typography>
            <ToggleButtonGroup
              exclusive
              value={operator}
              onChange={(_, v) => {
                if (v === null) return;
                setOperator(v);
                setStartStation(null); // stations differ per operator
                setDesiredTrain(null); // and so does the rolling stock
              }}
              sx={{ display: "flex", flexWrap: "wrap", mb: 2 }}
            >
              {data.operators.map((op) => (
                <ToggleButton key={op.name} value={op.name} sx={{ textTransform: "none" }}>
                  <CircleIcon sx={{ fontSize: 12, color: op.color, mr: 1 }} />
                  {op.name}
                </ToggleButton>
              ))}
              <ToggleButton value={RANDOM_OPERATOR} sx={{ textTransform: "none" }}>
                <CasinoIcon sx={{ fontSize: 16, mr: 1 }} />
                Random
              </ToggleButton>
            </ToggleButtonGroup>
            <Stack
              direction="row"
              sx={{
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 1,
              }}
            >
              <Typography variant="overline" color="text.secondary">
                Shift length
              </Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={mode}
                onChange={(_, v) => v !== null && setMode(v)}
              >
                <ToggleButton value="minutes" sx={{ textTransform: "none" }}>
                  By duration
                </ToggleButton>
                <ToggleButton value="legs" sx={{ textTransform: "none" }}>
                  By legs
                </ToggleButton>
              </ToggleButtonGroup>
            </Stack>
            <Box sx={{ px: 1, mb: 3 }}>
              {mode === "minutes" ? (
                <Slider
                  value={minutesTarget}
                  onChange={(_, v) => setMinutesTarget(v as number)}
                  min={30}
                  max={240}
                  step={15}
                  valueLabelDisplay="auto"
                  valueLabelFormat={(v) => fmtDuration(v)}
                  marks={[
                    { value: 60, label: "1 h" },
                    { value: 120, label: "2 h" },
                    { value: 180, label: "3 h" },
                  ]}
                />
              ) : (
                <Slider
                  value={legsTarget}
                  onChange={(_, v) => setLegsTarget(v as number)}
                  min={2}
                  max={12}
                  step={1}
                  valueLabelDisplay="auto"
                  marks={[
                    { value: 4, label: "4" },
                    { value: 8, label: "8" },
                    { value: 12, label: "12" },
                  ]}
                />
              )}
            </Box>
            <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
              Sign on at
            </Typography>
            <Autocomplete
              options={stationOptions}
              value={startStation}
              onChange={(_, v) => setStartStation(v)}
              disabled={randomOperator}
              size="small"
              sx={{ mb: 3, maxWidth: 360 }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  placeholder={randomOperator ? "Pick an operator first" : "Any station"}
                />
              )}
            />
            <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
              Your train
            </Typography>
            <Autocomplete
              options={trainOptions}
              value={trainOptions.find((t) => t.name === desiredTrain) ?? null}
              onChange={(_, v) => setDesiredTrain(v?.name ?? null)}
              getOptionLabel={(t) => t.name}
              isOptionEqualToValue={(a, b) => a.name === b.name}
              size="small"
              sx={{ mb: 3, maxWidth: 360 }}
              renderOption={({ key, ...props }, t) => (
                <Box
                  component="li"
                  key={key}
                  {...props}
                  sx={{ display: "flex", alignItems: "center", gap: 1 }}
                >
                  <TractionIcon traction={t.traction} />
                  {t.name}
                  <Typography variant="caption" color="text.secondary" sx={{ ml: "auto" }}>
                    {TRACTION[t.traction].label}
                  </Typography>
                </Box>
              )}
              renderInput={(params) => (
                <TextField
                  {...params}
                  placeholder="Any train"
                />
              )}
            />
            <Button
              variant="contained"
              size="large"
              startIcon={<RouteIcon />}
              onClick={onGenerate}
              fullWidth
            >
              {shift ? "Generate another shift" : "Generate shift"}
            </Button>
          </Paper>

          {badLink && (
            <Alert severity="warning" onClose={() => setBadLink(false)}>
              This shift link is no longer valid — generate a new shift.
            </Alert>
          )}
          {realtime && !rtOffered && (
            <Alert
              severity="info"
              action={
                <Stack direction="row" spacing={0.5}>
                  {companionDownloads.links.map((item) => (
                    <Button
                      key={item.label}
                      color="inherit"
                      size="small"
                      href={item.url}
                      sx={{ whiteSpace: "nowrap" }}
                    >
                      {item.label}
                    </Button>
                  ))}
                </Stack>
              }
            >
              Real time needs the free companion on your gaming PC ({companionDownloads.osLabel}).{" "}
              {companionDownloads.instruction}{" "}
              <Link
                href="https://github.com/maksimts-kool/scrshift2"
                target="_blank"
                rel="noreferrer"
              >
                Source
              </Link>
            </Alert>
          )}
          {realtime && rtOffered && (
            <RtBanner
              st={rtSt}
              error={rtError}
              shift={shift}
              live={live}
              lastAct={lastAct}
            />
          )}
          {realtime && rtOffered && rtSt && <CompanionUpdateNote st={rtSt} />}

          {shift ? (
            <ShiftView
              shift={shift}
              selectedTrain={selectedTrain}
              onSelectTrain={setSelectedTrain}
              liveTrain={realtime && live ? liveTrainText(live) : null}
              rt={realtime && live && starts ? { live, starts } : undefined}
            />
          ) : (
            <Paper variant="outlined" sx={{ p: 6, textAlign: "center", color: "text.secondary" }}>
              <TrainIcon sx={{ fontSize: 48, mb: 1 }} />
              <Typography>
                Pick an operator and length, then generate a shift.
              </Typography>
            </Paper>
          )}

          <Typography variant="caption" color="text.secondary" sx={{ textAlign: "center" }}>
            Fan-made, not affiliated with SCR.
          </Typography>
        </Stack>
      </Container>
    </ThemeProvider>
  );
}
