import { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  DEFAULT_SETTINGS,
  appInfo,
  loadSettings,
  saveSettings,
  type AppInfo,
  type Settings,
} from "../services/settings";

export interface SettingsApi {
  settings: Settings;
  /** the saved settings have been read (until then `settings` are the defaults) */
  loaded: boolean;
  /** null in a browser */
  info: AppInfo | null;
  save: (next: Settings) => Promise<void>;
  error: string | null;
}

export const SettingsContext = createContext<SettingsApi | null>(null);

/** the app's settings, from the provider in app/providers.tsx */
export function useSettings(): SettingsApi {
  const api = useContext(SettingsContext);
  if (!api) throw new Error("useSettings needs the SettingsContext provider");
  return api;
}

/** loads the settings once and keeps them; for the provider */
export function useSettingsState(): SettingsApi {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all([loadSettings(), appInfo()])
      .then(([s, i]) => {
        if (!alive) return;
        setSettings(s);
        setInfo(i);
      })
      .catch((e: unknown) => alive && setError(String((e as Error)?.message ?? e)))
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (next: Settings) => {
    try {
      setSettings(await saveSettings(next));
      setError(null);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      throw e;
    }
  }, []);

  return { settings, loaded, info, save, error };
}
