import { createContext, useCallback, useContext, useState } from "react";
import { loadSettings, saveSettings, type Settings } from "../services/settings";

export interface SettingsApi {
  settings: Settings;
  save: (next: Settings) => void;
}

export const SettingsContext = createContext<SettingsApi | null>(null);

/** the site's settings, from the provider in app/providers.tsx */
export function useSettings(): SettingsApi {
  const api = useContext(SettingsContext);
  if (!api) throw new Error("useSettings needs the SettingsContext provider");
  return api;
}

/** reads the settings once (the store is loaded before the first render); for the provider */
export function useSettingsState(): SettingsApi {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const save = useCallback((next: Settings) => setSettings(saveSettings(next)), []);
  return { settings, save };
}
