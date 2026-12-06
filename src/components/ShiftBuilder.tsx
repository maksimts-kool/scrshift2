import {
  Autocomplete,
  Box,
  Button,
  ButtonBase,
  Chip,
  Divider,
  IconButton,
  InputAdornment,
  Paper,
  Slider,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import DepartureBoardRoundedIcon from "@mui/icons-material/DepartureBoardRounded";
import DirectionsRailwayRoundedIcon from "@mui/icons-material/DirectionsRailwayRounded";
import DirectionsTransitRoundedIcon from "@mui/icons-material/DirectionsTransitRounded";
import FormatListNumberedRoundedIcon from "@mui/icons-material/FormatListNumberedRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import type { Train } from "../types";
import {
  RANDOM_OPERATOR,
  data,
  fmtDuration,
  operatorAccent,
} from "../lib/format";
import { TRACTION } from "../lib/legView";
import { OperatorIcon, TractionIcon } from "./Icons";

interface ShiftBuilderProps {
  operator: string;
  onOperatorChange: (op: string) => void;
  mode: "legs" | "minutes";
  onModeChange: (mode: "legs" | "minutes") => void;
  legsTarget: number;
  onLegsTargetChange: (v: number) => void;
  minutesTarget: number;
  onMinutesTargetChange: (v: number) => void;
  stationOptions: string[];
  startStation: string | null;
  onStartStationChange: (v: string | null) => void;
  trainOptions: Train[];
  desiredTrain: string | null;
  onDesiredTrainChange: (v: string | null) => void;
  onGenerate: () => void;
  hasShift: boolean;
  onCollapse?: () => void;
}

function SectionLabel({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mb: 0.75, color: "text.secondary" }}>
      {icon}
      <Typography variant="overline" sx={{ lineHeight: 1.2 }}>
        {text}
      </Typography>
    </Stack>
  );
}

export function ShiftBuilder({
  operator,
  onOperatorChange,
  mode,
  onModeChange,
  legsTarget,
  onLegsTargetChange,
  minutesTarget,
  onMinutesTargetChange,
  stationOptions,
  startStation,
  onStartStationChange,
  trainOptions,
  desiredTrain,
  onDesiredTrainChange,
  onGenerate,
  hasShift,
  onCollapse,
}: ShiftBuilderProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const randomOperator = operator === RANDOM_OPERATOR;
  const activeAccent = randomOperator ? theme.palette.primary.main : operatorAccent(operator, isDark);

  const operatorItems = [
    ...data.operators.map((op) => ({
      value: op.name,
      label: op.name.replace(/^Stepford /, ""),
      fullName: op.name,
      color: operatorAccent(op.name, isDark),
    })),
    {
      value: RANDOM_OPERATOR,
      label: "Random",
      fullName: "Random operator",
      color: theme.palette.primary.main,
    },
  ];

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 2,
        borderRadius: 3,
      }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1.5 }}>
        <Box
          sx={{
            width: 28,
            height: 28,
            borderRadius: 1.5,
            bgcolor: alpha(activeAccent, 0.14),
            color: activeAccent,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <TuneRoundedIcon sx={{ fontSize: 17 }} />
        </Box>
        <Typography variant="subtitle1" sx={{ flexGrow: 1, fontWeight: 700 }}>
          Shift Builder
        </Typography>
        {hasShift && onCollapse && (
          <Tooltip title="Collapse builder to expand legs view">
            <IconButton size="small" onClick={onCollapse}>
              <ChevronLeftRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Stack>

      <Divider sx={{ mb: 1.75 }} />

      {/* Operator grid */}
      <Box sx={{ mb: 2 }}>
        <SectionLabel
          icon={<DirectionsRailwayRoundedIcon sx={{ fontSize: 15 }} />}
          text="Operator"
        />
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 0.85,
          }}
        >
          {operatorItems.map((op) => {
            const selected = operator === op.value;
            return (
              <Tooltip key={op.value} title={op.fullName} enterDelay={500}>
                <ButtonBase
                  onClick={() => onOperatorChange(op.value)}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "flex-start",
                    gap: 0.9,
                    px: 1.15,
                    py: 0.85,
                    borderRadius: 2,
                    border: "1.5px solid",
                    borderColor: selected ? op.color : "divider",
                    bgcolor: selected
                      ? alpha(op.color, isDark ? 0.2 : 0.1)
                      : alpha(theme.palette.action.hover, 0.02),
                    color: selected ? "text.primary" : "text.secondary",
                    transition: "all 140ms ease",
                    textAlign: "left",
                    "&:hover": {
                      borderColor: alpha(op.color, 0.7),
                      bgcolor: alpha(op.color, isDark ? 0.14 : 0.07),
                    },
                  }}
                >
                  <OperatorIcon
                    operator={op.value}
                    sx={{
                      fontSize: 17,
                      color: op.color,
                      flexShrink: 0,
                    }}
                  />
                  <Typography
                    variant="body2"
                    noWrap
                    sx={{
                      fontWeight: selected ? 700 : 500,
                      fontSize: "0.82rem",
                    }}
                  >
                    {op.label}
                  </Typography>
                </ButtonBase>
              </Tooltip>
            );
          })}
        </Box>
      </Box>

      {/* Shift length */}
      <Box sx={{ mb: 2 }}>
        <Stack
          direction="row"
          sx={{ alignItems: "center", justifyContent: "space-between", mb: 0.75, gap: 1 }}
        >
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "text.secondary" }}>
            {mode === "minutes" ? (
              <TimerRoundedIcon sx={{ fontSize: 15 }} />
            ) : (
              <FormatListNumberedRoundedIcon sx={{ fontSize: 15 }} />
            )}
            <Typography variant="overline" sx={{ lineHeight: 1.2 }}>
              Length
            </Typography>
          </Stack>
          <Chip
            size="small"
            label={mode === "minutes" ? fmtDuration(minutesTarget) : `${legsTarget} legs`}
            sx={{
              fontWeight: 700,
              fontFamily: "monospace",
              bgcolor: alpha(activeAccent, 0.14),
              color: activeAccent,
            }}
          />
        </Stack>

        <ToggleButtonGroup
          exclusive
          fullWidth
          size="small"
          value={mode}
          onChange={(_, v) => v !== null && onModeChange(v)}
          sx={{
            mb: 1,
            "& .MuiToggleButton-root": {
              py: 0.45,
              fontSize: "0.78rem",
            },
          }}
        >
          <ToggleButton value="minutes">
            <TimerRoundedIcon sx={{ fontSize: 15, mr: 0.6 }} />
            Duration
          </ToggleButton>
          <ToggleButton value="legs">
            <FormatListNumberedRoundedIcon sx={{ fontSize: 15, mr: 0.6 }} />
            Legs
          </ToggleButton>
        </ToggleButtonGroup>

        <Box sx={{ px: 1 }}>
          {mode === "minutes" ? (
            <Slider
              value={minutesTarget}
              onChange={(_, v) => onMinutesTargetChange(v as number)}
              min={30}
              max={240}
              step={15}
              valueLabelDisplay="auto"
              valueLabelFormat={(v) => fmtDuration(v)}
              marks={[
                { value: 60, label: "1h" },
                { value: 120, label: "2h" },
                { value: 180, label: "3h" },
                { value: 240, label: "4h" },
              ]}
              sx={{ color: activeAccent }}
            />
          ) : (
            <Slider
              value={legsTarget}
              onChange={(_, v) => onLegsTargetChange(v as number)}
              min={2}
              max={12}
              step={1}
              valueLabelDisplay="auto"
              marks={[
                { value: 2, label: "2" },
                { value: 4, label: "4" },
                { value: 8, label: "8" },
                { value: 12, label: "12" },
              ]}
              sx={{ color: activeAccent }}
            />
          )}
        </Box>
      </Box>

      {/* Sign on station */}
      <Box sx={{ mb: 1.75 }}>
        <SectionLabel
          icon={<DepartureBoardRoundedIcon sx={{ fontSize: 15 }} />}
          text="Sign on at"
        />
        <Autocomplete
          options={stationOptions}
          value={startStation}
          onChange={(_, v) => onStartStationChange(v)}
          disabled={randomOperator}
          size="small"
          renderInput={(params) => (
            <TextField
              {...params}
              placeholder={randomOperator ? "Pick an operator first" : "Any station"}
              slotProps={{
                ...params.slotProps,
                input: {
                  ...params.slotProps.input,
                  startAdornment: (
                    <>
                      <InputAdornment position="start" sx={{ mr: 0.25 }}>
                        <DepartureBoardRoundedIcon
                          sx={{ fontSize: 17, color: "text.disabled" }}
                        />
                      </InputAdornment>
                      {params.slotProps.input.startAdornment}
                    </>
                  ),
                },
              }}
            />
          )}
        />
      </Box>

      {/* Desired train */}
      <Box sx={{ mb: 2.25 }}>
        <SectionLabel
          icon={<DirectionsTransitRoundedIcon sx={{ fontSize: 15 }} />}
          text="Your train"
        />
        <Autocomplete
          options={trainOptions}
          value={trainOptions.find((t) => t.name === desiredTrain) ?? null}
          onChange={(_, v) => onDesiredTrainChange(v?.name ?? null)}
          getOptionLabel={(t) => t.name}
          isOptionEqualToValue={(a, b) => a.name === b.name}
          size="small"
          renderOption={({ key, ...props }, t) => (
            <Box
              component="li"
              key={key}
              {...props}
              sx={{ display: "flex", alignItems: "center", gap: 1 }}
            >
              <TractionIcon traction={t.traction} />
              <Typography variant="body2" noWrap>
                {t.name}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ ml: "auto" }}>
                {TRACTION[t.traction].label}
              </Typography>
            </Box>
          )}
          renderInput={(params) => {
            const current = trainOptions.find((t) => t.name === desiredTrain);
            return (
              <TextField
                {...params}
                placeholder="Any train"
                slotProps={{
                  ...params.slotProps,
                  input: {
                    ...params.slotProps.input,
                    startAdornment: (
                      <>
                        <InputAdornment position="start" sx={{ mr: 0.25 }}>
                          {current ? (
                            <TractionIcon traction={current.traction} />
                          ) : (
                            <DirectionsTransitRoundedIcon
                              sx={{ fontSize: 17, color: "text.disabled" }}
                            />
                          )}
                        </InputAdornment>
                        {params.slotProps.input.startAdornment}
                      </>
                    ),
                  },
                }}
              />
            );
          }}
        />
      </Box>

      <Button
        variant="contained"
        size="large"
        startIcon={hasShift ? <RefreshRoundedIcon /> : <AutoAwesomeRoundedIcon />}
        onClick={onGenerate}
        fullWidth
        sx={{
          py: 1.1,
          bgcolor: activeAccent,
          color: "#fff",
          boxShadow: `0 4px 14px ${alpha(activeAccent, 0.35)}`,
          "&:hover": {
            bgcolor: activeAccent,
            filter: "brightness(1.06)",
          },
        }}
      >
        {hasShift ? "Generate another shift" : "Generate shift"}
      </Button>
    </Paper>
  );
}
