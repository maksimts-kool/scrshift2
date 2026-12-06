import { Box, type SxProps, type Theme } from "@mui/material";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import CasinoRoundedIcon from "@mui/icons-material/CasinoRounded";
import DirectionsRailwayRoundedIcon from "@mui/icons-material/DirectionsRailwayRounded";
import EastRoundedIcon from "@mui/icons-material/EastRounded";
import FlightTakeoffRoundedIcon from "@mui/icons-material/FlightTakeoffRounded";
import SpeedRoundedIcon from "@mui/icons-material/SpeedRounded";
import SubwayRoundedIcon from "@mui/icons-material/SubwayRounded";
import TramRoundedIcon from "@mui/icons-material/TramRounded";
import type { Train } from "../types";
import { RANDOM_OPERATOR } from "../lib/format";
import { TRACTION } from "../lib/legView";

export function TractionIcon({ traction, sx }: { traction: Train["traction"]; sx?: SxProps<Theme> }) {
  const { Icon, color } = TRACTION[traction];
  return <Icon sx={[{ fontSize: 16, color: `${color} !important` }, ...(Array.isArray(sx) ? sx : [sx])]} />;
}

/** Distinct icon for each SCR operator (plus Random). */
export function OperatorIcon({
  operator,
  sx,
}: {
  operator: string;
  sx?: SxProps<Theme>;
}) {
  const Icon =
    operator === RANDOM_OPERATOR
      ? CasinoRoundedIcon
      : operator === "Metro"
        ? SubwayRoundedIcon
        : operator === "Waterline"
          ? TramRoundedIcon
          : operator === "AirLink"
            ? FlightTakeoffRoundedIcon
            : operator === "Stepford Express"
              ? SpeedRoundedIcon
              : DirectionsRailwayRoundedIcon;
  return <Icon sx={[{ fontSize: 18 }, ...(Array.isArray(sx) ? sx : [sx])]} />;
}

/** Icon arrow replacing generic "→" between stations. */
export function RouteArrow({ sx }: { sx?: SxProps<Theme> }) {
  return (
    <ArrowForwardRoundedIcon
      aria-label="to"
      sx={[
        {
          fontSize: 15,
          verticalAlign: "middle",
          color: "text.secondary",
          mx: 0.4,
          flexShrink: 0,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}

/** Slim icon arrow replacing generic "→" between departure and arrival times. */
export function TimeArrow({ sx }: { sx?: SxProps<Theme> }) {
  return (
    <EastRoundedIcon
      aria-label="until"
      sx={[
        {
          fontSize: 14,
          verticalAlign: "middle",
          color: "text.disabled",
          mx: 0.35,
          flexShrink: 0,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}

/** Animated pulsing indicator dot for active/live status. */
export function PulsingDot({ color = "success.main", pulse = true }: { color?: string; pulse?: boolean }) {
  return (
    <Box
      sx={{
        position: "relative",
        width: 10,
        height: 10,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {pulse && (
        <Box
          sx={{
            position: "absolute",
            inset: -2,
            borderRadius: "50%",
            bgcolor: color,
            animation: "scrPulse 1.8s ease-in-out infinite",
          }}
        />
      )}
      <Box
        sx={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          bgcolor: color,
          position: "relative",
        }}
      />
    </Box>
  );
}
