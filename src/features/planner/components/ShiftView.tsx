import { Box, Chip, Paper, Stack, Typography } from "@mui/material";
import CircleIcon from "@mui/icons-material/Circle";
import SwapVertIcon from "@mui/icons-material/SwapVert";
import type { Shift, Train } from "../../../core/generator/types";
import { ukFormat } from "../../../core/realtime/clock";
import { matchRosterTrain } from "../../../core/realtime/matching";
import type { LiveShift } from "../../../core/realtime/types";
import { byClass, operatorColor, trainByName } from "../../../data";
import { TimeLegend } from "../../realtime/components/TimeLegend";
import { fmtDuration } from "../format";
import { ShiftLegCard } from "./ShiftLeg";
import { TrainSelector } from "./TrainSelector";

/** A generated shift: summary, train roster and every leg, live in real-time mode. */
export function ShiftView({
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
    .sort(byClass);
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
        <TrainSelector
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
            <ShiftLegCard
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
