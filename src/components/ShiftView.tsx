import {
  Box,
  Button,
  Drawer,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import AltRouteRoundedIcon from "@mui/icons-material/AltRouteRounded";
import PinDropRoundedIcon from "@mui/icons-material/PinDropRounded";
import ViewAgendaRoundedIcon from "@mui/icons-material/ViewAgendaRounded";
import type { Shift, Train } from "../types";
import { matchRosterTrain, type LiveShift } from "../lib/realtime";
import { classNum, trainByName } from "../lib/format";
import { ShiftOverview } from "./ShiftOverview";
import { LegGridCard } from "./LegGridCard";
import { LegInspector } from "./LegInspector";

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
}: ShiftViewProps) {
  const theme = useTheme();
  const isWide = useMediaQuery(theme.breakpoints.up("lg"));
  const isMd = useMediaQuery(theme.breakpoints.up("md"));
  const canDockInspector = isWide || (!builderOpen && isMd);

  const roster = shift.trainRoster
    .map((n) => trainByName.get(n))
    .filter((t): t is Train => t != null)
    .sort((a, b) => classNum(a.name) - classNum(b.name) || a.name.localeCompare(b.name));

  const lockedTrain = rt ? matchRosterTrain(liveTrain ?? null, roster) : null;

  const rtWindow = rt
    ? {
        startMin: rt.starts[0],
        endMin: rt.starts[rt.starts.length - 1] + shift.legs[shift.legs.length - 1].durationMin,
      }
    : null;

  const safeIdx = Math.min(Math.max(0, selectedLegIndex), shift.legs.length - 1);
  const inspectedLeg = shift.legs[safeIdx];
  const inspectedRt = rt
    ? {
        status: rt.live.legs[safeIdx].status,
        service: rt.live.legs[safeIdx].service,
        startMin: rt.starts[safeIdx],
      }
    : undefined;

  // Choose grid column density so all legs fit comfortably on screen without vertical scrolling
  const gridColumns = (() => {
    if (!inspectorOpen && !builderOpen) {
      return { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", md: "repeat(3, minmax(0, 1fr))", xl: "repeat(4, minmax(0, 1fr))" };
    }
    if (!inspectorOpen || !builderOpen) {
      return { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", xl: "repeat(3, minmax(0, 1fr))" };
    }
    return { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(2, minmax(0, 1fr))" };
  })();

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

      {/* Main legs grid + optional side inspector */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns:
            canDockInspector && inspectorOpen ? "minmax(0, 1fr) 350px" : "minmax(0, 1fr)",
          gap: 2,
          alignItems: "start",
        }}
      >
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: gridColumns,
            gap: 1.5,
          }}
        >
          {shift.legs.map((leg, i) => (
            <LegGridCard
              key={`${leg.route.code}-${i}`}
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
