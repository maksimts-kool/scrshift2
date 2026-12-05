import { Stack, Typography } from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ScheduleIcon from "@mui/icons-material/Schedule";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { TIME_COLORS } from "../../../theme";

/** real-time colour code for times, shown beside the shift title */
const TIME_LEGEND = [
  { label: "Upcoming", color: TIME_COLORS.upcoming, Icon: ScheduleIcon },
  { label: "Late", color: TIME_COLORS.late, Icon: WarningAmberIcon },
  { label: "Passed", color: TIME_COLORS.passed, Icon: CheckCircleIcon },
];

export function TimeLegend() {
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
