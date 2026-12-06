import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CssBaseline,
  Paper,
  Stack,
  ThemeProvider,
  Typography,
  alpha,
  useMediaQuery,
} from "@mui/material";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import DirectionsRailwayRoundedIcon from "@mui/icons-material/DirectionsRailwayRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import type { Shift } from "./types";
import { generateShift } from "./lib/generator";
import { loadLive, saveLive, shiftFromId, shiftId } from "./lib/shiftId";
import {
  activityFromFeed,
  advanceLiveShift,
  estimateLegStarts,
  initialLiveShift,
  liveTrainText,
  rtAvailable,
  rtFeed,
  rtStart,
  rtStatus,
  ukNow,
  type Activity,
  type LiveShift,
  type RtStatus,
} from "./lib/realtime";
import {
  RANDOM_OPERATOR,
  data,
  stationsForOperator,
  trainByName,
  trainsForOperator,
} from "./lib/format";
import { useCompanionDownloads } from "./lib/companion";
import { createAppTheme } from "./theme";
import { AppHeader, type ThemePreference, type TrackingMode } from "./components/AppHeader";
import { StatusStrip } from "./components/StatusStrip";
import { ShiftBuilder } from "./components/ShiftBuilder";
import { ShiftView, type ShiftLayoutMode } from "./components/ShiftView";

/**
 * The address bar mirrors the mode: /planner, /realtime, and once a shift is
 * generated in real time, /realtime/<shift id> (see lib/shiftId.ts), so a
 * reload or a reopened tab picks the same shift — and its progress — back up.
 * `?train=` keeps the roster pick when it isn't the shift's default.
 */
interface UrlState {
  tracking: TrackingMode;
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

function urlFor(tracking: TrackingMode, shift: Shift | null, train: string | null): string {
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

export default function App() {
  const companionDownloads = useCompanionDownloads();
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");
  const [themePref, setThemePref] = useState<ThemePreference>(() => {
    try {
      const saved = window.localStorage.getItem("scr-theme");
      if (saved === "light" || saved === "dark" || saved === "system") return saved;
    } catch {
      // ignore storage errors
    }
    return "system";
  });

  const resolvedDark = themePref === "system" ? prefersDark : themePref === "dark";
  const theme = useMemo(() => createAppTheme(resolvedDark ? "dark" : "light"), [resolvedDark]);

  const onCycleTheme = () => {
    setThemePref((prev) => {
      const next: ThemePreference =
        prev === "system" ? "dark" : prev === "dark" ? "light" : "system";
      try {
        window.localStorage.setItem("scr-theme", next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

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

  // Dashboard layout controls: builder & grid while choosing; live leg promoted to main component when driving
  const [builderOpen, setBuilderOpen] = useState(
    () => !(boot.live && boot.live.legs.some((l) => l.status === "live" || l.status === "done")),
  );
  const [layoutMode, setLayoutMode] = useState<ShiftLayoutMode>(() =>
    boot.live && boot.live.legs.some((l) => l.status === "live" || l.status === "done")
      ? "live"
      : "grid",
  );
  const [selectedLegIndex, setSelectedLegIndex] = useState(() => {
    if (!boot.live) return 0;
    const liveIdx = boot.live.legs.findIndex((l) => l.status === "live");
    if (liveIdx >= 0) return liveIdx;
    const nextIdx = boot.live.legs.findIndex((l) => l.status !== "done");
    return nextIdx >= 0 ? nextIdx : 0;
  });
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [tracking, setTracking] = useState<TrackingMode>(boot.tracking);

  // ---- real-time mode ----
  const [rtOffered, setRtOffered] = useState(false);
  const realtime = tracking === "rt";
  const [rtSt, setRtSt] = useState<RtStatus | null>(null);
  const [rtError, setRtError] = useState<string | null>(null);
  const [rtRetryTick, setRtRetryTick] = useState(0);
  const [live, setLive] = useState<LiveShift | null>(boot.live);
  const [lastAct, setLastAct] = useState<Activity | null>(null);
  const [nowUk, setNowUk] = useState(() => ukNow());
  const shiftRef = useRef<Shift | null>(null);
  shiftRef.current = shift;
  const liveRef = useRef<LiveShift | null>(null);
  liveRef.current = live;

  // same-origin/configured companion (dev server, hosted companion)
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
    probe();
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
  }, [realtime, rtOffered, rtRetryTick]);

  // keep estimates fresh even without new activity
  useEffect(() => {
    if (!realtime) return;
    const iv = setInterval(() => setNowUk(ukNow()), 30_000);
    return () => clearInterval(iv);
  }, [realtime]);

  // When live: automatically collapse the builder, promote the live leg to the main component,
  // and advance to the next upcoming leg as soon as the current live leg finishes.
  const prevLiveIdxRef = useRef(-1);
  useEffect(() => {
    const liveIdx = live ? live.legs.findIndex((l) => l.status === "live") : -1;
    if (liveIdx >= 0 && liveIdx !== prevLiveIdxRef.current) {
      setBuilderOpen(false);
      setLayoutMode("live");
      setSelectedLegIndex(liveIdx);
      setInspectorOpen(true);
    } else if (liveIdx < 0 && prevLiveIdxRef.current >= 0 && live) {
      const nextIdx = live.legs.findIndex((l) => l.status !== "done");
      if (nextIdx >= 0) setSelectedLegIndex(nextIdx);
    }
    prevLiveIdxRef.current = liveIdx;
  }, [live]);

  // address bar follows the state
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
        setLive(null);
        return;
      }
      const next = !url.id
        ? null
        : cur && shiftId(cur) === url.id
          ? cur
          : shiftFromId(data, url.id, url.train);
      if (url.id && !next) setBadLink(true);
      setShift(next);
      setSelectedLegIndex(0);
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

  const onTrackingChange = (v: TrackingMode) => {
    setTracking(v);
    setRtError(null);
    setLive(v === "rt" && shift ? liveFor(shift) : null);
    if (v === "rt" && !rtOffered) {
      void rtAvailable({ probeLocal: true }).then((ok) => ok && setRtOffered(true));
    }
  };

  const randomOperator = operator === RANDOM_OPERATOR;
  const stationOptions = useMemo(() => stationsForOperator(operator), [operator]);
  const trainOptions = useMemo(() => trainsForOperator(operator), [operator]);

  const onGenerate = () => {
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
      startStation: randomOperator ? null : startStation,
      train: desiredTrain,
    });
    setSelectedTrain(next?.train ?? null);
    setShift(next);
    setSelectedLegIndex(0);
    setLayoutMode("grid");
    setBadLink(false);
    setLive(realtime && next ? initialLiveShift(next) : null);
  };

  const starts = useMemo(
    () => (realtime && shift && live ? estimateLegStarts(shift, live, nowUk) : null),
    [realtime, shift, live, nowUk],
  );

  const showBuilder = !shift || builderOpen;

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
        {/* Sticky top navigation + ALWAYS-VISIBLE global status dock */}
        <Box sx={{ position: "sticky", top: 0, zIndex: theme.zIndex.appBar }}>
          <AppHeader
            tracking={tracking}
            onTrackingChange={onTrackingChange}
            themePref={themePref}
            onCycleTheme={onCycleTheme}
            builderOpen={showBuilder}
            onToggleBuilder={() => setBuilderOpen((v) => !v)}
            hasShift={shift != null}
          />
          <StatusStrip
            tracking={tracking}
            onTrackingChange={onTrackingChange}
            rtOffered={rtOffered}
            rtSt={rtSt}
            rtError={rtError}
            onRetryRt={() => setRtRetryTick((n) => n + 1)}
            shift={shift}
            selectedTrain={selectedTrain}
            live={live}
            lastAct={lastAct}
            nowUk={nowUk}
            companionDownloads={companionDownloads}
            selectedLegIndex={selectedLegIndex}
            onFocusLeg={(idx) => {
              setSelectedLegIndex(idx);
              if (realtime) setLayoutMode("live");
              else setInspectorOpen(true);
            }}
          />
        </Box>

        {/* Wide responsive dashboard: Builder sits beside All Legs so nothing requires scrolling up/down */}
        <Box
          component="main"
          sx={{
            flexGrow: 1,
            width: "100%",
            px: { xs: 1.5, sm: 2 },
            py: { xs: 1.5, sm: 2 },
          }}
        >
          {badLink && (
            <Alert severity="warning" onClose={() => setBadLink(false)} sx={{ mb: 2, borderRadius: 2.5 }}>
              This shift link is no longer valid — generate a new shift.
            </Alert>
          )}

          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "minmax(0, 1fr)",
                md: showBuilder ? "310px minmax(0, 1fr)" : "minmax(0, 1fr)",
              },
              gap: 1.75,
              alignItems: "start",
            }}
          >
            {showBuilder && (
              <Box sx={{ position: { md: "sticky" }, top: { md: 120 } }}>
                <ShiftBuilder
                  operator={operator}
                  onOperatorChange={(v) => {
                    setOperator(v);
                    setStartStation(null);
                    setDesiredTrain(null);
                  }}
                  mode={mode}
                  onModeChange={setMode}
                  legsTarget={legsTarget}
                  onLegsTargetChange={setLegsTarget}
                  minutesTarget={minutesTarget}
                  onMinutesTargetChange={setMinutesTarget}
                  stationOptions={stationOptions}
                  startStation={startStation}
                  onStartStationChange={setStartStation}
                  trainOptions={trainOptions}
                  desiredTrain={desiredTrain}
                  onDesiredTrainChange={setDesiredTrain}
                  onGenerate={onGenerate}
                  hasShift={shift != null}
                  onCollapse={shift ? () => setBuilderOpen(false) : undefined}
                />
              </Box>
            )}

            <Box sx={{ minWidth: 0 }}>
              {shift ? (
                <ShiftView
                  shift={shift}
                  selectedTrain={selectedTrain}
                  onSelectTrain={setSelectedTrain}
                  liveTrain={realtime && live ? liveTrainText(live) : null}
                  rt={realtime && live && starts ? { live, starts } : undefined}
                  selectedLegIndex={selectedLegIndex}
                  onSelectLeg={setSelectedLegIndex}
                  inspectorOpen={inspectorOpen}
                  onToggleInspector={setInspectorOpen}
                  builderOpen={showBuilder}
                  layoutMode={layoutMode}
                  onLayoutModeChange={setLayoutMode}
                />
              ) : (
                <Paper
                  variant="outlined"
                  sx={{
                    p: { xs: 4, sm: 6 },
                    borderRadius: 3,
                    textAlign: "center",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: { md: 420 },
                    bgcolor: alpha(theme.palette.primary.main, resolvedDark ? 0.04 : 0.02),
                  }}
                >
                  <Box
                    sx={{
                      width: 64,
                      height: 64,
                      borderRadius: 3,
                      bgcolor: alpha(theme.palette.primary.main, 0.14),
                      color: "primary.main",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      mb: 2,
                    }}
                  >
                    <DirectionsRailwayRoundedIcon sx={{ fontSize: 36 }} />
                  </Box>
                  <Typography variant="h5" sx={{ mb: 1 }}>
                    Plan your next SCR shift
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 440, mb: 3 }}>
                    Pick an operator, shift duration or leg count, optional sign-on station, and
                    rolling stock on the left. Every leg will appear side-by-side here so you can
                    review the whole shift at a glance.
                  </Typography>
                  <Stack direction="row" spacing={1.5} sx={{ flexWrap: "wrap", justifyContent: "center", rowGap: 1 }}>
                    <Button
                      variant="contained"
                      size="large"
                      startIcon={<AutoAwesomeRoundedIcon />}
                      onClick={onGenerate}
                    >
                      Generate shift now
                    </Button>
                    <Button
                      variant="outlined"
                      size="large"
                      startIcon={realtime ? <TuneRoundedIcon /> : <SensorsRoundedIcon />}
                      onClick={() => onTrackingChange(realtime ? "off" : "rt")}
                    >
                      {realtime ? "Use Planner mode" : "Enable Real time"}
                    </Button>
                  </Stack>
                </Paper>
              )}
            </Box>
          </Box>
        </Box>

        <Box
          component="footer"
          sx={{
            py: 1.5,
            px: 2,
            borderTop: "1px solid",
            borderColor: "divider",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 0.75,
            color: "text.secondary",
          }}
        >
          <InfoOutlinedIcon sx={{ fontSize: 14 }} />
          <Typography variant="caption">
            Fan-made virtual shift generator, not affiliated with Stepford County Railway.
          </Typography>
        </Box>
      </Box>
    </ThemeProvider>
  );
}
