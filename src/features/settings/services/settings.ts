import { readValue, writeValue } from "./store";

/**
 * The website's own settings, kept in localStorage. What the helper needs
 * (the Roblox log folder, its update checks) lives in the helper and is
 * changed through its API (features/realtime/services/companion-api.ts).
 */

export type ThemeMode = "system" | "light" | "dark";

export interface Settings {
  theme: ThemeMode;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
};

const KEY = "settings";
const THEMES: readonly ThemeMode[] = ["system", "light", "dark"];

export function loadSettings(): Settings {
  const saved = readValue(KEY) as Partial<Settings> | null | undefined;
  const theme = saved && THEMES.includes(saved.theme as ThemeMode) ? (saved.theme as ThemeMode) : null;
  return { ...DEFAULT_SETTINGS, ...(theme ? { theme } : {}) };
}

export function saveSettings(settings: Settings): Settings {
  writeValue(KEY, settings);
  return settings;
}
