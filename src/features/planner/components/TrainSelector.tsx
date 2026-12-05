import { Box, Chip, Stack, Typography } from "@mui/material";
import SensorsIcon from "@mui/icons-material/Sensors";
import TrainIcon from "@mui/icons-material/Train";
import type { Train } from "../../../core/generator/types";
import { TractionIcon } from "../../../components/ui";
import { TRACTION_STYLE } from "../../../theme";

/**
 * Every train legal on all legs of the shift, shown as tappable chips so the
 * driver can pick which one they'll actually run. This replaces the per-leg
 * "Stock: …" wiki sentence — the whole-shift roster is the number that matters.
 */
export function TrainSelector({
  roster,
  selected,
  onSelect,
  accent,
  locked = false,
}: {
  roster: Train[];
  selected: string | null;
  onSelect: (name: string) => void;
  accent: string;
  /** real-time: highlight the driven train and stop the driver re-picking */
  locked?: boolean;
}) {
  if (roster.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        No single train can work every leg.
      </Typography>
    );
  }
  const tractions = [...new Set(roster.map((t) => t.traction))];
  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
        {locked ? (
          <SensorsIcon fontSize="small" sx={{ color: "success.main" }} />
        ) : (
          <TrainIcon fontSize="small" sx={{ color: "text.secondary" }} />
        )}
        <Typography variant="body2" color="text.secondary">
          {locked ? (
            <>
              Driving <strong>{selected}</strong>
            </>
          ) : (
            <>
              <strong>{roster.length}</strong> trains fit every leg — tap yours
            </>
          )}
        </Typography>
      </Stack>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
        {roster.map((t) => {
          const on = t.name === selected;
          return (
            <Chip
              key={t.name}
              size="small"
              label={t.name}
              onClick={locked ? undefined : () => onSelect(t.name)}
              icon={
                <TractionIcon
                  traction={t.traction}
                  sx={{
                    ml: "8px !important",
                    mr: "-2px !important",
                    // on the filled accent chip the traction colour washes out
                    ...(on && { color: "#fff !important" }),
                  }}
                />
              }
              variant={on ? "filled" : "outlined"}
              sx={{
                cursor: locked ? "default" : "pointer",
                fontWeight: on ? 700 : 400,
                // locked: fade the trains you're not in so the live one stands out
                opacity: locked && !on ? 0.4 : 1,
                ...(on && { bgcolor: accent, color: "#fff" }),
              }}
            />
          );
        })}
      </Box>
      <Stack direction="row" spacing={1.5} sx={{ mt: 1, flexWrap: "wrap" }}>
        {tractions.map((tr) => (
          <Stack key={tr} direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
            <TractionIcon traction={tr} />
            <Typography variant="caption" color="text.secondary">
              {TRACTION_STYLE[tr].label}
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}
