import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

export interface UpdaterState {
  /** updates are possible at all (desktop app) */
  supported: boolean;
  checking: boolean;
  /** a newer version, once a check found one */
  update: Update | null;
  /** a check finished and found nothing newer */
  upToDate: boolean;
  installing: boolean;
  /** download progress 0–1 while installing, when the size is known */
  progress: number | null;
  error: string | null;
  check: () => Promise<void>;
  install: () => Promise<void>;
}

const errorText = (e: unknown) => String((e as Error)?.message ?? e);

/**
 * App updates through the Tauri Updater: asks the release feed for a newer
 * version (once at start-up when `autoCheck`, or on demand), then downloads,
 * installs and restarts.
 */
export function useUpdater(autoCheck: boolean): UpdaterState {
  const supported = isTauri();
  const [checking, setChecking] = useState(false);
  const [update, setUpdate] = useState<Update | null>(null);
  const [upToDate, setUpToDate] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoChecked = useRef(false);

  const runCheck = useCallback(async () => {
    if (!supported) return;
    setChecking(true);
    setError(null);
    try {
      const found = await check();
      setUpdate(found);
      setUpToDate(found == null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking(false);
    }
  }, [supported]);

  useEffect(() => {
    if (!autoCheck || autoChecked.current) return;
    autoChecked.current = true;
    void runCheck();
  }, [autoCheck, runCheck]);

  const install = useCallback(async () => {
    if (!update) return;
    setInstalling(true);
    setError(null);
    let total = 0;
    let done = 0;
    try {
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        else if (ev.event === "Progress") {
          done += ev.data.chunkLength;
          if (total > 0) setProgress(Math.min(1, done / total));
        }
      });
      await relaunch();
    } catch (e) {
      setError(errorText(e));
      setInstalling(false);
      setProgress(null);
    }
  }, [update]);

  return { supported, checking, update, upToDate, installing, progress, error, check: runCheck, install };
}
