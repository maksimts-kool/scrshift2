import {
  Box,
  Card,
  CardActionArea,
  Chip,
  Stack,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import AccessTimeRoundedIcon from "@mui/icons-material/AccessTimeRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import PinDropRoundedIcon from "@mui/icons-material/PinDropRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import StarsRoundedIcon from "@mui/icons-material/StarsRounded";
import SyncAltRoundedIcon from "@mui/icons-material/SyncAltRounded";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import TrainRoundedIcon from "@mui/icons-material/TrainRounded";
import UTurnLeftRoundedIcon from "@mui/icons-material/UTurnLeftRounded";
import type { ShiftLeg } from "../types";
import { fmtDuration, operatorAccent } from "../lib/format";
import { resolveLegTimes, type LegRt } from "../lib/legView";
import { PulsingDot, RouteArrow, TimeArrow } from "./Icons";

interface LegGridCardProps {
  leg: ShiftLeg;
  index: number;
  selected: boolean;
  onSelect: () => void;
  turnaroundMin: number;
  rt?: LegRt;
}

export function LegGridCard({
  leg,
  index,
  selected,
  onSelect,
  turnaroundMin,
  rt,
}: LegGridCardProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const accent = operatorAccent(leg.route.operator, isDark);
  const live = rt?.service ?? null;
  const isLive = rt?.status === "live";
  const isDone = rt?.status === "done";
  const { depart, arrive, departColor, arriveColor } = resolveLegTimes(leg, rt);

  const borderColor = isLive
    ? theme.palette.success.main
    : selected
      ? accent
      : theme.palette.divider;

  const statusChip = isLive ? (
    <Chip
      size="small"
      color="success"
      icon={
        <Box sx={{ pl: 0.75, display: "flex", alignItems: "center" }}>
          <PulsingDot color={theme.palette.success.contrastText} />
        </Box>
      }
      label="LIVE"
      sx={{ fontWeight: 700, height: 22, fontSize: "0.7rem" }}
    />
  ) : isDone ? (
    <Chip
      size="small"
      color="info"
      variant="outlined"
      icon={<CheckCircleRoundedIcon sx={{ fontSize: 14 }} />}
      label="Done"
      sx={{ height: 22, fontSize: "0.7rem" }}
    />
  ) : rt ? (
    <Chip
      size="small"
      variant="outlined"
      icon={<ScheduleRoundedIcon sx={{ fontSize: 13 }} />}
      label="Est."
      sx={{ height: 22, fontSize: "0.7rem" }}
    />
  ) : null;

  return (
    <Card
      variant="outlined"
      sx={{
        borderRadius: 2.5,
        borderColor,
        borderWidth: selected || isLive ? 1.5 : 1,
        borderLeft: `4px solid ${isLive ? theme.palette.success.main : accent}`,
        bgcolor: isLive
          ? alpha(theme.palette.success.main, isDark ? 0.1 : 0.05)
          : selected
            ? alpha(accent, isDark ? 0.12 : 0.05)
            : "background.paper",
        opacity: isDone && !selected ? 0.8 : 1,
        boxShadow: selected
          ? `0 0 0 2px ${alpha(isLive ? theme.palette.success.main : accent, 0.2)}`
          : "none",
        transition: "border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease",
        height: "100%",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <CardActionArea
        onClick={onSelect}
        sx={{
          p: 1.5,
          flexGrow: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "stretch",
          justifyContent: "space-between",
          gap: 1,
        }}
      >
        {/* Top bar: Leg #, Status, Route code, Turnaround badge */}
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.5 }}>
          <Chip
            size="small"
            label={`Leg ${index + 1}`}
            sx={{
              bgcolor: accent,
              color: "#fff",
              fontWeight: 700,
              height: 22,
              fontSize: "0.72rem",
            }}
          />
          {statusChip}
          <Typography
            variant="caption"
            sx={{
              fontFamily: "monospace",
              fontWeight: 700,
              fontSize: "0.8rem",
              px: 0.7,
              py: 0.15,
              borderRadius: 1,
              bgcolor: alpha(theme.palette.text.primary, isDark ? 0.09 : 0.06),
            }}
          >
            {live?.headcode ? `${live.headcode} ` : ""}
            {leg.route.code}
          </Typography>

          <Box sx={{ flexGrow: 1 }} />

          {index > 0 && (
            <Tooltip
              title={`Reverse at ${leg.from}${!rt && turnaroundMin > 0 ? ` (${turnaroundMin} min turnaround)` : ""}`}
            >
              <Chip
                size="small"
                variant="outlined"
                icon={<UTurnLeftRoundedIcon sx={{ fontSize: 13 }} />}
                label={!rt && turnaroundMin > 0 ? `${turnaroundMin}m` : "Rev"}
                sx={{
                  height: 21,
                  fontSize: "0.68rem",
                  color: "text.secondary",
                  "& .MuiChip-label": { px: 0.6 },
                }}
              />
            </Tooltip>
          )}
          <ChevronRightRoundedIcon
            sx={{
              fontSize: 18,
              color: selected ? accent : "text.disabled",
            }}
          />
        </Stack>

        {/* Stations with icon arrow */}
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", rowGap: 0.25 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
            {leg.from}
          </Typography>
          <RouteArrow sx={{ color: accent, fontSize: 16 }} />
          <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
            {leg.to}
          </Typography>
        </Box>

        {/* Times + metrics row */}
        <Stack spacing={0.65}>
          <Stack
            direction="row"
            spacing={0.5}
            sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 0.4 }}
          >
            <Stack direction="row" sx={{ alignItems: "center", fontFamily: "monospace", fontSize: "0.84rem" }}>
              <AccessTimeRoundedIcon sx={{ fontSize: 14, color: "text.secondary", mr: 0.5 }} />
              <Box component="span" sx={{ color: departColor, fontWeight: departColor ? 700 : 600 }}>
                {depart}
              </Box>
              <TimeArrow />
              <Box component="span" sx={{ color: arriveColor, fontWeight: arriveColor ? 700 : 600 }}>
                {arrive}
              </Box>
            </Stack>

            <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: "text.secondary" }}>
              <Stack direction="row" spacing={0.3} sx={{ alignItems: "center" }}>
                <TimerRoundedIcon sx={{ fontSize: 13 }} />
                <Typography variant="caption" sx={{ fontWeight: 500 }}>
                  {fmtDuration(leg.durationMin)}
                </Typography>
              </Stack>
              <Stack direction="row" spacing={0.3} sx={{ alignItems: "center" }}>
                <PinDropRoundedIcon sx={{ fontSize: 13 }} />
                <Typography variant="caption" sx={{ fontWeight: 500 }}>
                  {leg.calls.length}
                </Typography>
              </Stack>
            </Stack>
          </Stack>

          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.35, color: "text.secondary" }}
          >
            <Stack direction="row" spacing={0.3} sx={{ alignItems: "center" }}>
              <StarsRoundedIcon sx={{ fontSize: 13, color: "warning.main" }} />
              <Typography variant="caption">{leg.route.points} pts</Typography>
            </Stack>
            <Stack direction="row" spacing={0.3} sx={{ alignItems: "center" }}>
              <BoltRoundedIcon sx={{ fontSize: 13, color: "info.main" }} />
              <Typography variant="caption">{leg.route.xp} XP</Typography>
            </Stack>
            {leg.reversed && (
              <Tooltip title="Running in reverse of wiki route direction">
                <Stack direction="row" spacing={0.3} sx={{ alignItems: "center" }}>
                  <SyncAltRoundedIcon sx={{ fontSize: 13 }} />
                  <Typography variant="caption">Reverse</Typography>
                </Stack>
              </Tooltip>
            )}
            {live?.unit && (
              <Stack direction="row" spacing={0.3} sx={{ alignItems: "center" }}>
                <TrainRoundedIcon sx={{ fontSize: 13 }} />
                <Typography variant="caption" sx={{ fontFamily: "monospace" }}>
                  {live.unit}
                </Typography>
              </Stack>
            )}
          </Stack>

          {isLive && live?.status && (
            <Stack
              direction="row"
              spacing={0.5}
              sx={{
                alignItems: "center",
                px: 0.9,
                py: 0.4,
                borderRadius: 1.5,
                bgcolor: alpha(theme.palette.success.main, isDark ? 0.18 : 0.12),
                color: "success.main",
              }}
            >
              <SensorsRoundedIcon sx={{ fontSize: 14, flexShrink: 0 }} />
              <Typography variant="caption" noWrap sx={{ fontWeight: 700 }}>
                {live.status}
              </Typography>
            </Stack>
          )}
        </Stack>
      </CardActionArea>
    </Card>
  );
}
