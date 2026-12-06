import {
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import AccessTimeRoundedIcon from "@mui/icons-material/AccessTimeRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import MyLocationRoundedIcon from "@mui/icons-material/MyLocationRounded";
import PinDropRoundedIcon from "@mui/icons-material/PinDropRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import SignpostRoundedIcon from "@mui/icons-material/SignpostRounded";
import StarsRoundedIcon from "@mui/icons-material/StarsRounded";
import SupportAgentRoundedIcon from "@mui/icons-material/SupportAgentRounded";
import SyncAltRoundedIcon from "@mui/icons-material/SyncAltRounded";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import TrainRoundedIcon from "@mui/icons-material/TrainRounded";
import UTurnLeftRoundedIcon from "@mui/icons-material/UTurnLeftRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import type { ShiftLeg, Train } from "../types";
import { ukFormat } from "../lib/realtime";
import { fmtDuration, fmtOffset, fmtSite, operatorAccent } from "../lib/format";
import { liveStopRow, resolveLegTimes, type LegRt } from "../lib/legView";
import { OperatorIcon, PulsingDot, RouteArrow, TimeArrow, TractionIcon } from "./Icons";
import { CallTimeline } from "./CallTimeline";
import { TimeLegend } from "./ShiftOverview";

interface LiveLegMainProps {
  leg: ShiftLeg;
  index: number;
  totalLegs: number;
  turnaroundMin: number;
  train: Train | null;
  rt?: LegRt;
  liveLegIndex: number;
  onJumpToLive: () => void;
  onPrev: () => void;
  onNext: () => void;
}

export function LiveLegMain({
  leg,
  index,
  totalLegs,
  turnaroundMin,
  train,
  rt,
  liveLegIndex,
  onJumpToLive,
  onPrev,
  onNext,
}: LiveLegMainProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const accent = operatorAccent(leg.route.operator, isDark);
  const live = rt?.service ?? null;
  const isLive = rt?.status === "live";
  const isDone = rt?.status === "done";
  const { depart, arrive, departColor, arriveColor } = resolveLegTimes(leg, rt);

  const notices = live
    ? live.notices.filter((n) => !/\brunning\b.*\blate\b|\blate by\b/i.test(n))
    : [];

  // Derive active/next stop summary & leg progress for live driving HUD
  const liveCalls = live?.calls ?? [];
  const passedCount = liveCalls.filter((c) => c.state === "passed").length;
  const currentCall =
    liveCalls.find((c) => c.state === "current") ??
    liveCalls.find((c) => c.state === "future") ??
    null;
  const legProgressPct =
    liveCalls.length > 0
      ? Math.round(((passedCount + (liveCalls.some((c) => c.state === "current") ? 0.5 : 0)) / liveCalls.length) * 100)
      : isDone
        ? 100
        : 0;

  const headerTint = isLive ? theme.palette.success.main : accent;

  return (
    <Paper
      variant="outlined"
      sx={{
        borderRadius: 3,
        overflow: "hidden",
        borderWidth: isLive ? 1.5 : 1,
        borderColor: isLive ? "success.main" : "divider",
        display: "flex",
        flexDirection: "column",
        height: "100%",
        boxShadow: isLive
          ? `0 6px 24px ${alpha(theme.palette.success.main, isDark ? 0.16 : 0.12)}`
          : "none",
      }}
    >
      {/* Hero service header */}
      <Box
        sx={{
          px: { xs: 2, sm: 2.75 },
          py: { xs: 1.75, sm: 2.25 },
          bgcolor: alpha(headerTint, isDark ? 0.14 : 0.08),
          borderBottom: "1px solid",
          borderColor: "divider",
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.75, mb: 1.25 }}>
          {isLive ? (
            <Chip
              size="small"
              color="success"
              icon={
                <Box sx={{ pl: 0.75, display: "flex", alignItems: "center" }}>
                  <PulsingDot color={theme.palette.success.contrastText} />
                </Box>
              }
              label="LIVE NOW"
              sx={{ fontWeight: 800, letterSpacing: "0.03em" }}
            />
          ) : isDone ? (
            <Chip
              size="small"
              color="info"
              variant="outlined"
              icon={<CheckCircleRoundedIcon sx={{ fontSize: 15 }} />}
              label="Completed"
              sx={{ fontWeight: 700 }}
            />
          ) : (
            <Chip
              size="small"
              color="primary"
              variant="outlined"
              icon={<PlayArrowRoundedIcon sx={{ fontSize: 16 }} />}
              label="Up Next"
              sx={{ fontWeight: 700 }}
            />
          )}

          <Chip
            size="small"
            icon={<OperatorIcon operator={leg.route.operator} sx={{ fontSize: 15, color: "#fff !important" }} />}
            label={`Leg ${index + 1} of ${totalLegs}`}
            sx={{ bgcolor: accent, color: "#fff", fontWeight: 700 }}
          />

          <Chip
            size="small"
            variant="outlined"
            label={`${live?.headcode ? `${live.headcode} ` : ""}${leg.route.code}`}
            sx={{ fontFamily: "monospace", fontWeight: 700 }}
          />

          {train && (
            <Chip
              size="small"
              variant="outlined"
              icon={<TractionIcon traction={train.traction} sx={{ ml: "6px !important" }} />}
              label={live?.unit ? `${train.name} · ${live.unit}` : train.name}
              sx={{ fontWeight: 600 }}
            />
          )}

          <Box sx={{ flexGrow: 1 }} />

          {liveLegIndex >= 0 && liveLegIndex !== index && (
            <Button
              size="small"
              variant="contained"
              color="success"
              startIcon={<MyLocationRoundedIcon sx={{ fontSize: 16 }} />}
              onClick={onJumpToLive}
              sx={{ py: 0.35, px: 1.25, fontSize: "0.78rem" }}
            >
              Back to Live Leg {liveLegIndex + 1}
            </Button>
          )}

          <Stack direction="row" spacing={0.25}>
            <Tooltip title="Previous leg">
              <span>
                <IconButton
                  size="small"
                  onClick={onPrev}
                  disabled={index <= 0}
                  sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1.75 }}
                >
                  <ChevronLeftRoundedIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Next leg">
              <span>
                <IconButton
                  size="small"
                  onClick={onNext}
                  disabled={index >= totalLegs - 1}
                  sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1.75 }}
                >
                  <ChevronRightRoundedIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        </Stack>

        {/* Big route heading */}
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", rowGap: 0.5, mb: 1.25 }}>
          <Typography variant="h5" sx={{ fontSize: { xs: "1.2rem", sm: "1.5rem" }, lineHeight: 1.2 }}>
            {leg.from}
          </Typography>
          <RouteArrow sx={{ fontSize: { xs: 20, sm: 24 }, color: accent, mx: 0.75 }} />
          <Typography variant="h5" sx={{ fontSize: { xs: "1.2rem", sm: "1.5rem" }, lineHeight: 1.2 }}>
            {leg.to}
          </Typography>
        </Box>

        {/* Big timetable + metadata row */}
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.75 }}>
          <Chip
            icon={<AccessTimeRoundedIcon sx={{ fontSize: 16 }} />}
            label={
              <Stack direction="row" sx={{ alignItems: "center", fontFamily: "monospace", fontSize: "0.95rem" }}>
                <Box component="span" sx={{ color: departColor, fontWeight: 700 }}>
                  {depart}
                </Box>
                <TimeArrow sx={{ fontSize: 16 }} />
                <Box component="span" sx={{ color: arriveColor, fontWeight: 700 }}>
                  {arrive}
                </Box>
              </Stack>
            }
            sx={{
              height: 30,
              bgcolor: alpha(theme.palette.background.paper, isDark ? 0.65 : 0.85),
              border: "1px solid",
              borderColor: "divider",
            }}
          />

          <Chip
            size="small"
            icon={<TimerRoundedIcon sx={{ fontSize: 15 }} />}
            label={fmtDuration(leg.durationMin)}
          />
          <Chip
            size="small"
            icon={<PinDropRoundedIcon sx={{ fontSize: 15 }} />}
            label={
              liveCalls.length > 0
                ? `${passedCount}/${liveCalls.length} stops`
                : `${leg.calls.length} stops`
            }
          />
          <Chip
            size="small"
            icon={<StarsRoundedIcon sx={{ fontSize: 15, color: "warning.main" }} />}
            label={`${leg.route.points} pts`}
          />
          <Chip
            size="small"
            icon={<BoltRoundedIcon sx={{ fontSize: 15, color: "info.main" }} />}
            label={`${leg.route.xp} XP`}
          />
          {leg.reversed && (
            <Chip
              size="small"
              variant="outlined"
              icon={<SyncAltRoundedIcon sx={{ fontSize: 14 }} />}
              label="Reverse direction"
            />
          )}
          {!train && live?.unit && (
            <Chip
              size="small"
              variant="outlined"
              icon={<TrainRoundedIcon sx={{ fontSize: 14 }} />}
              label={live.unit}
              sx={{ fontFamily: "monospace" }}
            />
          )}
        </Stack>
      </Box>

      {/* Live progress bar across stops */}
      {(isLive || isDone) && (
        <LinearProgress
          variant="determinate"
          value={legProgressPct}
          color={isLive ? "success" : "info"}
          sx={{ height: 4 }}
        />
      )}

      {/* Live driving HUD banner (current status + next stop details) */}
      {(isLive && (live?.status || currentCall)) && (
        <Box
          sx={{
            px: { xs: 2, sm: 2.75 },
            py: 1.4,
            bgcolor: alpha(theme.palette.success.main, isDark ? 0.12 : 0.06),
            borderBottom: "1px solid",
            borderColor: alpha(theme.palette.success.main, 0.25),
          }}
        >
          <Stack
            direction="row"
            spacing={1.25}
            sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 0.75 }}
          >
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
              <SensorsRoundedIcon sx={{ color: "success.main", fontSize: 20 }} />
              <Box>
                <Typography variant="subtitle2" sx={{ color: "success.main", fontWeight: 700, lineHeight: 1.25 }}>
                  {live?.status ?? (currentCall ? `Next stop: ${currentCall.station}` : "Running live")}
                </Typography>
                {currentCall && live?.status && (
                  <Typography variant="caption" color="text.secondary">
                    Next calling point: <strong>{currentCall.station}</strong>
                  </Typography>
                )}
              </Box>
            </Stack>

            {currentCall && (
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: "wrap", rowGap: 0.5 }}>
                {(fmtSite(currentCall.departed ?? currentCall.arrived) ??
                  currentCall.estimated ??
                  currentCall.scheduled) && (
                  <Chip
                    size="small"
                    color={currentCall.delayMin > 0 ? "warning" : "success"}
                    variant="outlined"
                    icon={<ScheduleRoundedIcon sx={{ fontSize: 14 }} />}
                    label={
                      fmtSite(currentCall.departed ?? currentCall.arrived) ??
                      currentCall.estimated ??
                      currentCall.scheduled
                    }
                    sx={{ fontFamily: "monospace", fontWeight: 700 }}
                  />
                )}
                {currentCall.platform && (
                  <Chip
                    size="small"
                    variant="outlined"
                    icon={<SignpostRoundedIcon sx={{ fontSize: 14 }} />}
                    label={`Plat. ${currentCall.platform}`}
                    sx={{ fontWeight: 600 }}
                  />
                )}
                {currentCall.dispatcher && (
                  <Chip
                    size="small"
                    variant="outlined"
                    icon={<SupportAgentRoundedIcon sx={{ fontSize: 14 }} />}
                    label={currentCall.dispatcher}
                  />
                )}
                {currentCall.delayMin > 0 && (
                  <Chip
                    size="small"
                    color="warning"
                    icon={<WarningAmberRoundedIcon sx={{ fontSize: 14 }} />}
                    label={`+${currentCall.delayMin} min`}
                    sx={{ fontWeight: 700 }}
                  />
                )}
              </Stack>
            )}
          </Stack>
        </Box>
      )}

      {/* Turnaround & notices strip */}
      {(index > 0 || notices.length > 0) && (
        <Box sx={{ px: { xs: 2, sm: 2.75 }, pt: 1.4 }}>
          <Stack spacing={0.75}>
            {index > 0 && (
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "text.secondary" }}>
                <UTurnLeftRoundedIcon sx={{ fontSize: 16 }} />
                <Typography variant="body2" color="text.secondary">
                  Reverse at <strong style={{ color: theme.palette.text.primary }}>{leg.from}</strong>
                  {!rt && turnaroundMin > 0 ? ` · ${turnaroundMin} min turnaround` : ""}
                </Typography>
              </Stack>
            )}
            {notices.map((n) => (
              <Stack
                key={n}
                direction="row"
                spacing={0.75}
                sx={{ alignItems: "center", color: "warning.main" }}
              >
                <WarningAmberRoundedIcon sx={{ fontSize: 16 }} />
                <Typography variant="body2" color="warning.main">
                  {n}
                </Typography>
              </Stack>
            ))}
          </Stack>
          <Divider sx={{ mt: 1.25 }} />
        </Box>
      )}

      {/* Spacious calling points timeline */}
      <Box sx={{ px: { xs: 1.5, sm: 2.25 }, py: 1.75, flexGrow: 1 }}>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 0.75, mb: 1.25 }}
        >
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "text.secondary" }}>
            <PinDropRoundedIcon sx={{ fontSize: 16, color: accent }} />
            <Typography variant="overline" sx={{ lineHeight: 1.2 }}>
              Calling points ({live ? live.calls.length : leg.calls.length})
            </Typography>
          </Stack>
          {rt && <TimeLegend />}
        </Stack>

        <Box>
          {live ? (
            <CallTimeline
              rows={live.calls.map((_, i) => liveStopRow(live, i))}
              accent={accent}
              train={isLive}
              wide
            />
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
              accent={accent}
              wide
            />
          )}
        </Box>
      </Box>
    </Paper>
  );
}
