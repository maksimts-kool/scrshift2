import {
  Box,
  Button,
  ButtonBase,
  Chip,
  Divider,
  Drawer,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  alpha,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import AccessTimeRoundedIcon from "@mui/icons-material/AccessTimeRounded";
import AltRouteRoundedIcon from "@mui/icons-material/AltRouteRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import DepartureBoardRoundedIcon from "@mui/icons-material/DepartureBoardRounded";
import FlagRoundedIcon from "@mui/icons-material/FlagRounded";
import GridViewRoundedIcon from "@mui/icons-material/GridViewRounded";
import PinDropRoundedIcon from "@mui/icons-material/PinDropRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import StarsRoundedIcon from "@mui/icons-material/StarsRounded";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import ViewAgendaRoundedIcon from "@mui/icons-material/ViewAgendaRounded";
import type { Shift, Train } from "../types";
import { matchRosterTrain, ukFormat, type LiveShift } from "../lib/realtime";
import { classNum, fmtDuration, operatorAccent, trainByName } from "../lib/format";
import { resolveLegTimes } from "../lib/legView";
import { OperatorIcon, PulsingDot, RouteArrow, TimeArrow, TractionIcon } from "./Icons";
import { ShiftOverview } from "./ShiftOverview";
import { LegGridCard } from "./LegGridCard";
import { LegInspector } from "./LegInspector";
import { LiveLegMain } from "./LiveLegMain";

export type ShiftLayoutMode = "grid" | "live";

interface ShiftViewProps {
  shift: Shift;
  selectedTrain: string | null;
  onSelectTrain: (name: string) => void;
  liveTrain?: string | null;
  rt?: { live: LiveShift; starts: number[] };
  selectedLegIndex: number;
  onSelectLeg: (index: number) => void;
  inspectorOpen: boolean;
  onToggleInspector: (open: boolean) => void;
  builderOpen: boolean;
  layoutMode: ShiftLayoutMode;
  onLayoutModeChange: (mode: ShiftLayoutMode) => void;
}

export function ShiftView({
  shift,
  selectedTrain,
  onSelectTrain,
  liveTrain,
  rt,
  selectedLegIndex,
  onSelectLeg,
  inspectorOpen,
  onToggleInspector,
  builderOpen,
  layoutMode,
  onLayoutModeChange,
}: ShiftViewProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const isWide = useMediaQuery(theme.breakpoints.up("lg"));
  const isMd = useMediaQuery(theme.breakpoints.up("md"));
  const canDockInspector = isWide || (!builderOpen && isMd);

  const accent = operatorAccent(shift.operator, isDark);

  const roster = shift.trainRoster
    .map((n) => trainByName.get(n))
    .filter((t): t is Train => t != null)
    .sort((a, b) => classNum(a.name) - classNum(b.name) || a.name.localeCompare(b.name));

  const lockedTrain = rt ? matchRosterTrain(liveTrain ?? null, roster) : null;
  const activeTrainName = lockedTrain ?? selectedTrain;
  const activeTrain = activeTrainName ? (trainByName.get(activeTrainName) ?? null) : null;

  const rtWindow = rt
    ? {
        startMin: rt.starts[0],
        endMin: rt.starts[rt.starts.length - 1] + shift.legs[shift.legs.length - 1].durationMin,
      }
    : null;

  const liveLegIndex = rt ? rt.live.legs.findIndex((l) => l.status === "live") : -1;
  const safeIdx = Math.min(Math.max(0, selectedLegIndex), shift.legs.length - 1);
  const inspectedLeg = shift.legs[safeIdx];
  const inspectedRt = rt
    ? {
        status: rt.live.legs[safeIdx].status,
        service: rt.live.legs[safeIdx].service,
        startMin: rt.starts[safeIdx],
      }
    : undefined;

  // LIVE FOCUS LAYOUT: The active live leg is the MAIN component, with a compact Shift & Legs rail beside it.
  if (rt && layoutMode === "live") {
    const first = shift.legs[0];
    const last = shift.legs[shift.legs.length - 1];
    const doneCount = rt.live.legs.filter((l) => l.status === "done").length;

    return (
      <Stack spacing={1.75}>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 0.75 }}
        >
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            <SensorsRoundedIcon
              sx={{ fontSize: 18, color: liveLegIndex >= 0 ? "success.main" : "primary.main" }}
            />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {liveLegIndex >= 0 ? "Live Driving View" : "Shift Driving View"}
            </Typography>
          </Stack>

          <ToggleButtonGroup
            exclusive
            size="small"
            value={layoutMode}
            onChange={(_, v) => v !== null && onLayoutModeChange(v as ShiftLayoutMode)}
            sx={{ "& .MuiToggleButton-root": { py: 0.35, px: 1.2, fontSize: "0.78rem" } }}
          >
            <ToggleButton value="live">
              <SensorsRoundedIcon sx={{ fontSize: 15, mr: 0.6 }} />
              Live focus
            </ToggleButton>
            <ToggleButton value="grid">
              <GridViewRoundedIcon sx={{ fontSize: 15, mr: 0.6 }} />
              All legs grid
            </ToggleButton>
          </ToggleButtonGroup>
        </Stack>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "minmax(0, 1fr)",
              md: "minmax(0, 1.35fr) minmax(320px, 0.9fr)",
              lg: "minmax(0, 1.45fr) minmax(360px, 0.85fr)",
            },
            gap: 1.75,
            alignItems: "stretch",
          }}
        >
          {/* MAIN COMPONENT: Live Service Hero + Calling Points Timeline */}
          <LiveLegMain
            leg={inspectedLeg}
            index={safeIdx}
            totalLegs={shift.legs.length}
            turnaroundMin={shift.turnaroundMin}
            train={activeTrain}
            rt={inspectedRt}
            liveLegIndex={liveLegIndex}
            onJumpToLive={() => liveLegIndex >= 0 && onSelectLeg(liveLegIndex)}
            onPrev={() => onSelectLeg(Math.max(0, safeIdx - 1))}
            onNext={() => onSelectLeg(Math.min(shift.legs.length - 1, safeIdx + 1))}
          />

          {/* SECONDARY SIDEBAR: Compact Shift Summary + All Legs list */}
          <Stack spacing={1.5} sx={{ height: "100%" }}>
            <Paper
              variant="outlined"
              sx={{
                p: 1.75,
                borderRadius: 3,
                borderTop: `3.5px solid ${accent}`,
              }}
            >
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
                <Box
                  sx={{
                    width: 28,
                    height: 28,
                    borderRadius: 1.5,
                    bgcolor: alpha(accent, isDark ? 0.22 : 0.14),
                    color: accent,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <OperatorIcon operator={shift.operator} sx={{ fontSize: 17 }} />
                </Box>
                <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                  <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                    {shift.operator}
                  </Typography>
                  {rtWindow && (
                    <Stack
                      direction="row"
                      sx={{ alignItems: "center", fontFamily: "monospace", fontSize: "0.75rem", color: "text.secondary" }}
                    >
                      <span>{ukFormat(rtWindow.startMin)}</span>
                      <TimeArrow sx={{ fontSize: 12, mx: 0.25 }} />
                      <span>{ukFormat(rtWindow.endMin)} UK</span>
                    </Stack>
                  )}
                </Box>
                <Chip
                  size="small"
                  color={doneCount === shift.legs.length ? "success" : "default"}
                  label={`${doneCount}/${shift.legs.length}`}
                  sx={{ fontFamily: "monospace", fontWeight: 700 }}
                />
              </Stack>

              <Stack
                direction="row"
                spacing={0.4}
                sx={{ alignItems: "center", flexWrap: "wrap", mb: 1, color: "text.secondary" }}
              >
                <DepartureBoardRoundedIcon sx={{ fontSize: 14, color: accent }} />
                <Typography variant="caption" sx={{ fontWeight: 600, color: "text.primary" }}>
                  {first.from}
                </Typography>
                <RouteArrow sx={{ fontSize: 13 }} />
                <FlagRoundedIcon sx={{ fontSize: 14, color: accent }} />
                <Typography variant="caption" sx={{ fontWeight: 600, color: "text.primary" }}>
                  {last.to}
                </Typography>
              </Stack>

              <Stack direction="row" spacing={0.6} sx={{ flexWrap: "wrap", rowGap: 0.6 }}>
                <Chip
                  size="small"
                  variant="outlined"
                  icon={<TimerRoundedIcon sx={{ fontSize: 13 }} />}
                  label={fmtDuration(shift.totalMin)}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  icon={<StarsRoundedIcon sx={{ fontSize: 13, color: "warning.main" }} />}
                  label={`${shift.totalPoints} pts`}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  icon={<BoltRoundedIcon sx={{ fontSize: 13, color: "info.main" }} />}
                  label={`${shift.totalXp} XP`}
                />
                {activeTrain && (
                  <Chip
                    size="small"
                    icon={
                      <TractionIcon
                        traction={activeTrain.traction}
                        sx={{ ml: "6px !important", fontSize: 14 }}
                      />
                    }
                    label={activeTrain.name}
                    sx={{ fontWeight: 600 }}
                  />
                )}
              </Stack>
            </Paper>

            {/* Compact All Legs Rail */}
            <Paper variant="outlined" sx={{ borderRadius: 3, overflow: "hidden", flexGrow: 1, display: "flex", flexDirection: "column" }}>
              <Stack
                direction="row"
                spacing={0.75}
                sx={{
                  px: 1.75,
                  py: 1.1,
                  alignItems: "center",
                  bgcolor: alpha(theme.palette.action.hover, 0.04),
                  borderBottom: "1px solid",
                  borderColor: "divider",
                }}
              >
                <AltRouteRoundedIcon sx={{ fontSize: 16, color: accent }} />
                <Typography variant="overline" sx={{ lineHeight: 1.2 }}>
                  Shift Legs ({shift.legs.length})
                </Typography>
              </Stack>

              <Stack divider={<Divider />} sx={{ flexGrow: 1 }}>
                {shift.legs.map((leg, i) => {
                  const legRt = {
                    status: rt.live.legs[i].status,
                    service: rt.live.legs[i].service,
                    startMin: rt.starts[i],
                  };
                  const isLegLive = legRt.status === "live";
                  const isLegDone = legRt.status === "done";
                  const isSelected = safeIdx === i;
                  const { depart, arrive, departColor, arriveColor } = resolveLegTimes(leg, legRt);

                  return (
                    <ButtonBase
                      key={`${leg.route.code}-${i}`}
                      onClick={() => onSelectLeg(i)}
                      sx={{
                        width: "100%",
                        textAlign: "left",
                        px: 1.5,
                        py: 1.1,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "stretch",
                        gap: 0.45,
                        borderLeft: `3.5px solid ${
                          isLegLive
                            ? theme.palette.success.main
                            : isSelected
                              ? accent
                              : "transparent"
                        }`,
                        bgcolor: isLegLive
                          ? alpha(theme.palette.success.main, isDark ? 0.14 : 0.08)
                          : isSelected
                            ? alpha(accent, isDark ? 0.12 : 0.06)
                            : "transparent",
                        opacity: isLegDone && !isSelected ? 0.65 : 1,
                        "&:hover": {
                          bgcolor: alpha(
                            isLegLive ? theme.palette.success.main : accent,
                            isDark ? 0.16 : 0.09,
                          ),
                        },
                      }}
                    >
                      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                        {isLegLive ? (
                          <PulsingDot color={theme.palette.success.main} />
                        ) : isLegDone ? (
                          <CheckCircleRoundedIcon sx={{ fontSize: 14, color: "info.main" }} />
                        ) : (
                          <ScheduleRoundedIcon sx={{ fontSize: 14, color: "text.disabled" }} />
                        )}
                        <Typography variant="caption" sx={{ fontWeight: 700, color: isLegLive ? "success.main" : "text.primary" }}>
                          Leg {i + 1}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{ fontFamily: "monospace", fontWeight: 700, color: "text.secondary" }}
                        >
                          {legRt.service?.headcode ? `${legRt.service.headcode} ` : ""}
                          {leg.route.code}
                        </Typography>
                        <Box sx={{ flexGrow: 1 }} />
                        <Stack direction="row" sx={{ alignItems: "center", fontFamily: "monospace", fontSize: "0.75rem" }}>
                          <AccessTimeRoundedIcon sx={{ fontSize: 12, color: "text.disabled", mr: 0.35 }} />
                          <Box component="span" sx={{ color: departColor, fontWeight: departColor ? 700 : 500 }}>
                            {depart}
                          </Box>
                          <TimeArrow sx={{ fontSize: 12, mx: 0.2 }} />
                          <Box component="span" sx={{ color: arriveColor, fontWeight: arriveColor ? 700 : 500 }}>
                            {arrive}
                          </Box>
                        </Stack>
                      </Stack>

                      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", rowGap: 0.15 }}>
                        <Typography variant="body2" sx={{ fontWeight: isSelected || isLegLive ? 700 : 500, fontSize: "0.82rem" }}>
                          {leg.from}
                        </Typography>
                        <RouteArrow sx={{ fontSize: 13, color: isLegLive ? "success.main" : accent }} />
                        <Typography variant="body2" sx={{ fontWeight: isSelected || isLegLive ? 700 : 500, fontSize: "0.82rem" }}>
                          {leg.to}
                        </Typography>
                      </Box>
                    </ButtonBase>
                  );
                })}
              </Stack>
            </Paper>
          </Stack>
        </Box>
      </Stack>
    );
  }

  // CHOOSING / ALL-LEGS FLEX-GRID LAYOUT (every row fills 100% width — no empty orphan slots)
  const inspectorElement = (
    <LegInspector
      leg={inspectedLeg}
      index={safeIdx}
      totalLegs={shift.legs.length}
      turnaroundMin={shift.turnaroundMin}
      rt={inspectedRt}
      onPrev={() => onSelectLeg(Math.max(0, safeIdx - 1))}
      onNext={() => onSelectLeg(Math.min(shift.legs.length - 1, safeIdx + 1))}
      onClose={() => onToggleInspector(false)}
    />
  );

  return (
    <Stack spacing={2}>
      <ShiftOverview
        shift={shift}
        roster={roster}
        selectedTrain={selectedTrain}
        lockedTrain={lockedTrain}
        onSelectTrain={onSelectTrain}
        rtWindow={rtWindow}
      />

      {/* Legs header bar */}
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 0.75 }}
      >
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
          <AltRouteRoundedIcon sx={{ fontSize: 18, color: "primary.main" }} />
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            All Legs ({shift.legs.length})
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: { xs: "none", sm: "inline" } }}>
            Select any leg to inspect calling points
          </Typography>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          {rt && (
            <ToggleButtonGroup
              exclusive
              size="small"
              value={layoutMode}
              onChange={(_, v) => v !== null && onLayoutModeChange(v as ShiftLayoutMode)}
              sx={{ "& .MuiToggleButton-root": { py: 0.35, px: 1.1, fontSize: "0.78rem" } }}
            >
              <ToggleButton value="live">
                <SensorsRoundedIcon
                  sx={{ fontSize: 15, mr: 0.55, color: liveLegIndex >= 0 ? "success.main" : undefined }}
                />
                Live focus
              </ToggleButton>
              <ToggleButton value="grid">
                <GridViewRoundedIcon sx={{ fontSize: 15, mr: 0.55 }} />
                All legs
              </ToggleButton>
            </ToggleButtonGroup>
          )}

          <Button
            size="small"
            variant={inspectorOpen ? "outlined" : "contained"}
            color="primary"
            startIcon={inspectorOpen ? <ViewAgendaRoundedIcon sx={{ fontSize: 16 }} /> : <PinDropRoundedIcon sx={{ fontSize: 16 }} />}
            onClick={() => onToggleInspector(!inspectorOpen)}
            sx={{ py: 0.35, px: 1.25, fontSize: "0.78rem" }}
          >
            {inspectorOpen ? "Hide calling points" : `Calling points (Leg ${safeIdx + 1})`}
          </Button>
        </Stack>
      </Stack>

      {/* Main legs flex-grid + optional side inspector */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns:
            canDockInspector && inspectorOpen ? "minmax(0, 1fr) 360px" : "minmax(0, 1fr)",
          gap: 1.75,
          alignItems: "start",
        }}
      >
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            gap: 1.25,
          }}
        >
          {shift.legs.map((leg, i) => (
            <Box
              key={`${leg.route.code}-${i}`}
              sx={{
                flex: "1 1 280px",
                minWidth: { xs: "100%", sm: 260 },
              }}
            >
              <LegGridCard
                leg={leg}
                index={i}
                selected={inspectorOpen && safeIdx === i}
                onSelect={() => {
                  onSelectLeg(i);
                  onToggleInspector(true);
                }}
                turnaroundMin={shift.turnaroundMin}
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
        </Box>

        {canDockInspector && inspectorOpen && (
          <Box sx={{ position: "sticky", top: 120 }}>{inspectorElement}</Box>
        )}
      </Box>

      {/* Mobile / narrow tablet slide-over drawer for calling points so the legs grid stays intact */}
      {!canDockInspector && (
        <Drawer
          anchor="right"
          open={inspectorOpen}
          onClose={() => onToggleInspector(false)}
          slotProps={{
            paper: {
              sx: {
                width: { xs: "100vw", sm: 400 },
                maxWidth: "100vw",
                p: 1.5,
                bgcolor: "background.default",
              },
            },
          }}
        >
          {inspectorElement}
        </Drawer>
      )}
    </Stack>
  );
}
