import { useMemo, type ReactNode } from "react";
import { CssBaseline, ThemeProvider, useMediaQuery } from "@mui/material";
import { SettingsContext, useSettingsState } from "../features/settings";
import { createAppTheme } from "../theme";

/** Settings and the MUI theme (light/dark from the settings, or the system's). */
export function AppProviders({ children }: { children: ReactNode }) {
  const settingsApi = useSettingsState();
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");
  const pref = settingsApi.settings.theme;
  const mode = pref === "system" ? (prefersDark ? "dark" : "light") : pref;
  const theme = useMemo(() => createAppTheme(mode), [mode]);
  return (
    <SettingsContext.Provider value={settingsApi}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </SettingsContext.Provider>
  );
}
