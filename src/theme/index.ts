import { createTheme, type Theme } from "@mui/material";
import type { Train } from "../core/generator/types";

/** SCR blue (Stepford Connect), the app's accent */
export const PRIMARY = "#0096EE";

export type ColorMode = "light" | "dark";

export function createAppTheme(mode: ColorMode): Theme {
  return createTheme({
    palette: { mode, primary: { main: PRIMARY } },
  });
}

/** colour + label per traction type, used for the roster, the train picker and legends */
export const TRACTION_STYLE: Record<Train["traction"], { label: string; color: string }> = {
  electric: { label: "Electric", color: "#0288d1" },
  diesel: { label: "Diesel", color: "#ed6c02" },
  bimode: { label: "Bi-mode", color: "#7b1fa2" },
};

/** real-time colour code for times: green = to come, orange = late, blue = passed */
export const TIME_COLORS = {
  upcoming: "success.main",
  late: "warning.main",
  passed: "info.main",
} as const;
