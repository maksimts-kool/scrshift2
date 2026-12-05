import {
  Autocomplete,
  Box,
  Button,
  Paper,
  Slider,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import CasinoIcon from "@mui/icons-material/Casino";
import CircleIcon from "@mui/icons-material/Circle";
import RouteIcon from "@mui/icons-material/Route";
import SensorsIcon from "@mui/icons-material/Sensors";
import TuneIcon from "@mui/icons-material/Tune";
import type { Shift } from "../../../core/generator/types";
import { TractionIcon } from "../../../components/ui";
import { RANDOM_OPERATOR, data } from "../../../data";
import { TRACTION_STYLE } from "../../../theme";
import { fmtDuration } from "../format";
import { useGeneratorOptions } from "../hooks/useGeneratorOptions";

/** Off = plain planner (no clock); rt = following the Roblox log live. */
export type Tracking = "off" | "rt";

/** The controls: planner / real-time mode, operator, shift length, sign-on station, train. */
export function ShiftGenerator({
  tracking,
  onTrackingChange,
  initialOperator,
  hasShift,
  onGenerate,
}: {
  tracking: Tracking;
  onTrackingChange: (t: Tracking) => void;
  /** operator of the shift the app opened with, if any */
  initialOperator: string | null;
  hasShift: boolean;
  onGenerate: (shift: Shift | null) => void;
}) {
  const o = useGeneratorOptions(initialOperator);
  return (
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
            <SensorsIcon sx={{ fontSize: 16, mr: 1, color: tracking === "rt" ? "success.main" : undefined }} />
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
        value={o.operator}
        onChange={(_, v) => v !== null && o.setOperator(v)}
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
          value={o.mode}
          onChange={(_, v) => v !== null && o.setMode(v)}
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
        {o.mode === "minutes" ? (
          <Slider
            value={o.minutesTarget}
            onChange={(_, v) => o.setMinutesTarget(v as number)}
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
            value={o.legsTarget}
            onChange={(_, v) => o.setLegsTarget(v as number)}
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
        options={o.stationOptions}
        value={o.startStation}
        onChange={(_, v) => o.setStartStation(v)}
        disabled={o.randomOperator}
        size="small"
        sx={{ mb: 3, maxWidth: 360 }}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={o.randomOperator ? "Pick an operator first" : "Any station"}
          />
        )}
      />
      <Typography variant="overline" color="text.secondary" sx={{ display: "block" }}>
        Your train
      </Typography>
      <Autocomplete
        options={o.trainOptions}
        value={o.trainOptions.find((t) => t.name === o.desiredTrain) ?? null}
        onChange={(_, v) => o.setDesiredTrain(v?.name ?? null)}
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
              {TRACTION_STYLE[t.traction].label}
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
        onClick={() => onGenerate(o.generate())}
        fullWidth
      >
        {hasShift ? "Generate another shift" : "Generate shift"}
      </Button>
    </Paper>
  );
}
