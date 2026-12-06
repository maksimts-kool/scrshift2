import {
  Box,
  Chip,
  Divider,
  IconButton,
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
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import PinDropRoundedIcon from "@mui/icons-material/PinDropRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import StarsRoundedIcon from "@mui/icons-material/StarsRounded";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import TrainRoundedIcon from "@mui/icons-material/TrainRounded";
import UTurnLeftRoundedIcon from "@mui/icons-material/UTurnLeftRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import type { ShiftLeg } from "../types";
import { ukFormat } from "../lib/realtime";
import { fmtDuration, fmtOffset, operatorAccent } from "../lib/format";
import { liveStopRow, resolveLegTimes, type LegRt } from "../lib/legView";
import { PulsingDot, RouteArrow, TimeArrow } from "./Icons";
import { CallTimeline } from "./CallTimeline";

interface LegInspectorProps {
  leg: ShiftLeg;
  index: number;
  totalLegs: number;
  turnaroundMin: number;
  rt?: LegRt;
  onPrev: () => void;
  onNext: () => void;
  onClose?: () => void;
}

export function LegInspector({
  leg,
  index,
  totalLegs,
  turnaroundMin,
  rt,
  onPrev,
  onNext,
  onClose,
}: LegInspectorProps) {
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

  return (
    <Paper
      variant="outlined"
      sx={{
        borderRadius: 3,
        overflow: "hidden",
        borderColor: isLive ? "success.main" : "divider",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Inspector header */}
      <Box
        sx={{
          px: 2,
          py: 1.5,
          bgcolor: alpha(isLive ? theme.palette.success.main : accent, isDark ? 0.14 : 0.08),
          borderBottom: "1px solid",
          borderColor: "divider",
        }}
      >
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mb: 0.9 }}>
          <Chip
            size="small"
            label={`Leg ${index + 1} / ${totalLegs}`}
            sx={{ bgcolor: accent, color: "#fff", fontWeight: 700 }}
          />
          {isLive && (
            <Chip
              size="small"
              color="success"
              icon={
                <Box sx={{ pl: 0.75, display: "flex", alignItems: "center" }}>
                  <PulsingDot color={theme.palette.success.contrastText} />
                </Box>
              }
              label="LIVE"
              sx={{ fontWeight: 700 }}
            />
          )}
          {isDone && (
            <Chip
              size="small"
              color="info"
              variant="outlined"
              icon={<CheckCircleRoundedIcon sx={{ fontSize: 15 }} />}
              label="Done"
            />
          )}
          {!isLive && !isDone && rt && (
            <Chip
              size="small"
              variant="outlined"
              icon={<ScheduleRoundedIcon sx={{ fontSize: 14 }} />}
              label="Estimated"
            />
          )}
          <Typography
            variant="caption"
            sx={{
              fontFamily: "monospace",
              fontWeight: 700,
              fontSize: "0.82rem",
              ml: 0.25,
            }}
          >
            {live?.headcode ? `${live.headcode} ` : ""}
            {leg.route.code}
          </Typography>

          <Box sx={{ flexGrow: 1 }} />

          <Tooltip title="Previous leg">
            <span>
              <IconButton size="small" onClick={onPrev} disabled={index <= 0}>
                <ChevronLeftRoundedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Next leg">
            <span>
              <IconButton size="small" onClick={onNext} disabled={index >= totalLegs - 1}>
                <ChevronRightRoundedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          {onClose && (
            <Tooltip title="Close calling points">
              <IconButton size="small" onClick={onClose}>
                <CloseRoundedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Stack>

        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", rowGap: 0.25, mb: 0.75 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
            {leg.from}
          </Typography>
          <RouteArrow sx={{ color: accent, fontSize: 17 }} />
          <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
            {leg.to}
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.5 }}>
          <Stack direction="row" sx={{ alignItems: "center", fontFamily: "monospace", fontSize: "0.85rem" }}>
            <AccessTimeRoundedIcon sx={{ fontSize: 15, color: "text.secondary", mr: 0.5 }} />
            <Box component="span" sx={{ color: departColor, fontWeight: departColor ? 700 : 600 }}>
              {depart}
            </Box>
            <TimeArrow />
            <Box component="span" sx={{ color: arriveColor, fontWeight: arriveColor ? 700 : 600 }}>
              {arrive}
            </Box>
          </Stack>
          <Stack direction="row" spacing={0.35} sx={{ alignItems: "center", color: "text.secondary" }}>
            <TimerRoundedIcon sx={{ fontSize: 14 }} />
            <Typography variant="caption">{fmtDuration(leg.durationMin)}</Typography>
          </Stack>
          <Stack direction="row" spacing={0.35} sx={{ alignItems: "center", color: "text.secondary" }}>
            <PinDropRoundedIcon sx={{ fontSize: 14 }} />
            <Typography variant="caption">{leg.calls.length} stops</Typography>
          </Stack>
          <Stack direction="row" spacing={0.35} sx={{ alignItems: "center", color: "text.secondary" }}>
            <StarsRoundedIcon sx={{ fontSize: 14, color: "warning.main" }} />
            <Typography variant="caption">{leg.route.points} pts</Typography>
          </Stack>
          <Stack direction="row" spacing={0.35} sx={{ alignItems: "center", color: "text.secondary" }}>
            <BoltRoundedIcon sx={{ fontSize: 14, color: "info.main" }} />
            <Typography variant="caption">{leg.route.xp} XP</Typography>
          </Stack>
          {live?.unit && (
            <Stack direction="row" spacing={0.35} sx={{ alignItems: "center", color: "text.secondary" }}>
              <TrainRoundedIcon sx={{ fontSize: 14 }} />
              <Typography variant="caption" sx={{ fontFamily: "monospace" }}>
                {live.unit}
              </Typography>
            </Stack>
          )}
        </Stack>
      </Box>

      {/* Live status & turnaround notes */}
      {(index > 0 || (isLive && live?.status) || notices.length > 0) && (
        <Box sx={{ px: 2, pt: 1.25 }}>
          <Stack spacing={0.75}>
            {index > 0 && (
              <Stack
                direction="row"
                spacing={0.75}
                sx={{ alignItems: "center", color: "text.secondary" }}
              >
                <UTurnLeftRoundedIcon sx={{ fontSize: 16 }} />
                <Typography variant="caption">
                  Reverse at <strong>{leg.from}</strong>
                  {!rt && turnaroundMin > 0 ? ` · ${turnaroundMin} min turnaround` : ""}
                </Typography>
              </Stack>
            )}
            {isLive && live?.status && (
              <Stack
                direction="row"
                spacing={0.75}
                sx={{
                  alignItems: "center",
                  px: 1,
                  py: 0.6,
                  borderRadius: 1.5,
                  bgcolor: alpha(theme.palette.success.main, isDark ? 0.16 : 0.1),
                  color: "success.main",
                }}
              >
                <SensorsRoundedIcon sx={{ fontSize: 16 }} />
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {live.status}
                </Typography>
              </Stack>
            )}
            {notices.map((n) => (
              <Stack
                key={n}
                direction="row"
                spacing={0.6}
                sx={{ alignItems: "center", color: "warning.main" }}
              >
                <WarningAmberRoundedIcon sx={{ fontSize: 15 }} />
                <Typography variant="caption" color="warning.main">
                  {n}
                </Typography>
              </Stack>
            ))}
          </Stack>
          <Divider sx={{ mt: 1.25 }} />
        </Box>
      )}

      {/* Calling points timeline */}
      <Box sx={{ p: 2, overflowY: "auto", maxHeight: { lg: "calc(100vh - 290px)" } }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mb: 1.25, color: "text.secondary" }}>
          <PinDropRoundedIcon sx={{ fontSize: 15 }} />
          <Typography variant="overline" sx={{ lineHeight: 1.2 }}>
            Calling points ({live ? live.calls.length : leg.calls.length})
          </Typography>
        </Stack>

        {live ? (
          <CallTimeline
            rows={live.calls.map((_, i) => liveStopRow(live, i))}
            accent={accent}
            train={isLive}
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
          />
        )}
      </Box>
    </Paper>
  );
}
