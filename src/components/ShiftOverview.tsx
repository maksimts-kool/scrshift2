import { Box, Chip, Divider, Paper, Stack, Typography, alpha, useTheme } from "@mui/material";
import AccessTimeRoundedIcon from "@mui/icons-material/AccessTimeRounded";
import AltRouteRoundedIcon from "@mui/icons-material/AltRouteRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import DepartureBoardRoundedIcon from "@mui/icons-material/DepartureBoardRounded";
import FlagRoundedIcon from "@mui/icons-material/FlagRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import StarsRoundedIcon from "@mui/icons-material/StarsRounded";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import UTurnLeftRoundedIcon from "@mui/icons-material/UTurnLeftRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import type { Shift, Train } from "../types";
import { ukFormat } from "../lib/realtime";
import { fmtDuration, operatorAccent } from "../lib/format";
import { OperatorIcon, RouteArrow, TimeArrow } from "./Icons";
import { TrainRoster } from "./TrainRoster";

const TIME_LEGEND = [
  { label: "Upcoming", color: "success.main", Icon: ScheduleRoundedIcon },
  { label: "Late", color: "warning.main", Icon: WarningAmberRoundedIcon },
  { label: "Passed", color: "info.main", Icon: CheckCircleRoundedIcon },
];

export function TimeLegend() {
  return (
    <Stack direction="row" spacing={1.25} sx={{ flexWrap: "wrap" }}>
      {TIME_LEGEND.map((l) => (
        <Stack key={l.label} direction="row" spacing={0.4} sx={{ alignItems: "center" }}>
          <l.Icon sx={{ fontSize: 15, color: l.color }} />
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 500 }}>
            {l.label}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

interface ShiftOverviewProps {
  shift: Shift;
  roster: Train[];
  selectedTrain: string | null;
  lockedTrain: string | null;
  onSelectTrain: (name: string) => void;
  rtWindow?: { startMin: number; endMin: number } | null;
}

export function ShiftOverview({
  shift,
  roster,
  selectedTrain,
  lockedTrain,
  onSelectTrain,
  rtWindow,
}: ShiftOverviewProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const accent = operatorAccent(shift.operator, isDark);
  const first = shift.legs[0];
  const last = shift.legs[shift.legs.length - 1];

  return (
    <Paper
      variant="outlined"
      sx={{
        p: { xs: 1.75, sm: 2.25 },
        borderRadius: 3,
        borderTop: `4px solid ${accent}`,
      }}
    >
      <Stack
        direction="row"
        spacing={1.25}
        sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1, mb: 1.25 }}
      >
        <Box
          sx={{
            width: 34,
            height: 34,
            borderRadius: 2,
            bgcolor: alpha(accent, isDark ? 0.22 : 0.14),
            color: accent,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <OperatorIcon operator={shift.operator} sx={{ fontSize: 20 }} />
        </Box>

        <Box sx={{ flexGrow: 1, minWidth: 200 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
            <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
              {shift.operator} Shift
            </Typography>
            {rtWindow && (
              <Chip
                size="small"
                variant="outlined"
                icon={<AccessTimeRoundedIcon sx={{ fontSize: 14 }} />}
                label={
                  <Stack direction="row" sx={{ alignItems: "center", fontFamily: "monospace", fontWeight: 600 }}>
                    <span>{ukFormat(rtWindow.startMin)}</span>
                    <TimeArrow sx={{ mx: 0.25 }} />
                    <span>{ukFormat(rtWindow.endMin)}</span>
                    <Box component="span" sx={{ ml: 0.5, fontFamily: "inherit", fontWeight: 400, opacity: 0.75 }}>
                      UK
                    </Box>
                  </Stack>
                }
              />
            )}
          </Stack>

          <Stack
            direction="row"
            spacing={0.5}
            sx={{ alignItems: "center", flexWrap: "wrap", mt: 0.35, color: "text.secondary" }}
          >
            <DepartureBoardRoundedIcon sx={{ fontSize: 15, color: accent }} />
            <Typography variant="body2" color="text.secondary">
              Sign on <strong style={{ color: theme.palette.text.primary }}>{first.from}</strong>
            </Typography>
            <RouteArrow />
            <FlagRoundedIcon sx={{ fontSize: 15, color: accent }} />
            <Typography variant="body2" color="text.secondary">
              Sign off <strong style={{ color: theme.palette.text.primary }}>{last.to}</strong>
            </Typography>
          </Stack>
        </Box>

        {rtWindow && <TimeLegend />}
      </Stack>

      <Stack direction="row" spacing={0.75} sx={{ flexWrap: "wrap", rowGap: 0.75, mb: 1.5 }}>
        <Chip
          size="small"
          icon={<AltRouteRoundedIcon sx={{ fontSize: 15 }} />}
          label={`${shift.legs.length} legs`}
          sx={{ fontWeight: 600 }}
        />
        <Chip
          size="small"
          icon={<TimerRoundedIcon sx={{ fontSize: 15 }} />}
          label={fmtDuration(shift.totalMin)}
          sx={{ fontWeight: 600 }}
        />
        <Chip
          size="small"
          icon={<StarsRoundedIcon sx={{ fontSize: 15, color: "warning.main" }} />}
          label={`${shift.totalPoints} pts`}
          sx={{ fontWeight: 600 }}
        />
        <Chip
          size="small"
          icon={<BoltRoundedIcon sx={{ fontSize: 15, color: "info.main" }} />}
          label={`${shift.totalXp} XP`}
          sx={{ fontWeight: 600 }}
        />
        {!rtWindow && shift.turnaroundMin > 0 && (
          <Chip
            size="small"
            variant="outlined"
            icon={<UTurnLeftRoundedIcon sx={{ fontSize: 14 }} />}
            label={`${shift.turnaroundMin} min turnaround`}
          />
        )}
      </Stack>

      <Divider sx={{ mb: 1.5 }} />

      <TrainRoster
        roster={roster}
        selected={lockedTrain ?? selectedTrain}
        onSelect={onSelectTrain}
        accent={accent}
        locked={lockedTrain != null}
      />
    </Paper>
  );
}
