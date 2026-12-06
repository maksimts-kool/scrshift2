import { Box, Chip, Stack, Typography, alpha } from "@mui/material";
import DirectionsTransitRoundedIcon from "@mui/icons-material/DirectionsTransitRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import SensorsRoundedIcon from "@mui/icons-material/SensorsRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import type { Train } from "../types";
import { TRACTION } from "../lib/legView";
import { TractionIcon } from "./Icons";

/**
 * Every train legal on all legs of the shift, shown as tappable chips so the
 * driver can pick which one they'll actually run.
 */
export function TrainRoster({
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
      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "warning.main" }}>
        <WarningAmberRoundedIcon sx={{ fontSize: 17 }} />
        <Typography variant="body2" color="text.secondary">
          No single train can work every leg.
        </Typography>
      </Stack>
    );
  }
  const tractions = [...new Set(roster.map((t) => t.traction))];
  return (
    <Box>
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 0.75, mb: 0.9 }}
      >
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
          {locked ? (
            <SensorsRoundedIcon sx={{ fontSize: 17, color: "success.main" }} />
          ) : (
            <DirectionsTransitRoundedIcon sx={{ fontSize: 17, color: "text.secondary" }} />
          )}
          <Typography variant="body2" color="text.secondary">
            {locked ? (
              <>
                Live train: <strong>{selected}</strong>
              </>
            ) : (
              <>
                <strong>{roster.length}</strong> trains fit every leg — pick yours
              </>
            )}
          </Typography>
          {locked && <LockRoundedIcon sx={{ fontSize: 14, color: "text.disabled" }} />}
        </Stack>

        <Stack direction="row" spacing={1.25} sx={{ flexWrap: "wrap" }}>
          {tractions.map((tr) => (
            <Stack key={tr} direction="row" spacing={0.4} sx={{ alignItems: "center" }}>
              <TractionIcon traction={tr} sx={{ fontSize: 14 }} />
              <Typography variant="caption" color="text.secondary">
                {TRACTION[tr].label}
              </Typography>
            </Stack>
          ))}
        </Stack>
      </Stack>

      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.6 }}>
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
                    ml: "7px !important",
                    mr: "-2px !important",
                    fontSize: 15,
                    ...(on && { color: "#fff !important" }),
                  }}
                />
              }
              variant={on ? "filled" : "outlined"}
              sx={{
                cursor: locked ? "default" : "pointer",
                fontWeight: on ? 700 : 500,
                opacity: locked && !on ? 0.38 : 1,
                transition: "all 120ms ease",
                ...(on
                  ? {
                      bgcolor: accent,
                      color: "#fff",
                      "&:hover": { bgcolor: accent },
                    }
                  : {
                      "&:hover": locked
                        ? undefined
                        : {
                            borderColor: accent,
                            bgcolor: alpha(accent, 0.08),
                          },
                    }),
              }}
            />
          );
        })}
      </Box>
    </Box>
  );
}
