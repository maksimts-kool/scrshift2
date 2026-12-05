import { invoke, isTauri } from "@tauri-apps/api/core";
import { readValue, writeValue } from "./store";

/**
 * App settings. In the desktop app they live on the native side
 * (src-tauri/src/commands/settings.rs, Tauri Store `settings.json`) because
 * the Roblox log watcher needs the log folder; in a browser, in localStorage.
 */

export type ThemeMode = "system" | "light" | "dark";

export interface Settings {
  /** Roblox log folder; null = the platform default */
  logDir: string | null;
  /** look for a new app version at start-up */
  checkUpdates: boolean;
  theme: ThemeMode;
}

export const DEFAULT_SETTINGS: Settings = {
  logDir: null,
  checkUpdates: true,
  theme: "system",
};

export interface AppInfo {
  name: string;
  version: string;
  os: "windows" | "linux" | "macos" | string;
  arch: string;
  /** where Roblox logs are looked for unless logDir says otherwise */
  defaultLogDirs: string[];
}

const BROWSER_KEY = "settings";

/**
 * A version as releases are named: MAJOR.MINOR ("3.1"). The app and update
 * feed carry it as MAJOR.MINOR.0 because Tauri needs three parts.
 */
export function shortVersion(v: string): string {
  return v.replace(/^v/, "").replace(/^(\d+\.\d+)\.0$/, "$1");
}

export async function loadSettings(): Promise<Settings> {
  if (isTauri()) return { ...DEFAULT_SETTINGS, ...(await invoke<Settings>("get_settings")) };
  const saved = readValue(BROWSER_KEY);
  return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === "object" ? saved : {}) };
}

export async function saveSettings(settings: Settings): Promise<Settings> {
  if (isTauri()) return await invoke<Settings>("save_settings", { settings });
  writeValue(BROWSER_KEY, settings);
  return settings;
}

/** null in a browser */
export async function appInfo(): Promise<AppInfo | null> {
  return isTauri() ? await invoke<AppInfo>("app_info") : null;
}
