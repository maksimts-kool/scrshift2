import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { LogLines, WatcherStatus } from "../../../core/realtime/types";

/**
 * The native Roblox log watcher (src-tauri/src/commands/roblox.rs). Only the
 * desktop app has one: a browser can't read files on the player's PC, so
 * real-time mode needs the app.
 */

/** running inside the desktop app (not a plain browser) */
export const realtimeAvailable = (): boolean => isTauri();

/** start following the newest Roblox log (idempotent) */
export const rtStart = () => invoke<WatcherStatus>("rt_start");

export const rtStop = () => invoke<void>("rt_stop");

export const rtStatus = () => invoke<WatcherStatus>("rt_status");

/** every relevant line read from the current log so far */
export const rtLines = () => invoke<LogLines>("rt_lines");

/** show the Roblox log folder in the file manager */
export const openLogFolder = () => invoke<void>("open_log_folder");

/** new relevant log lines as Roblox writes them */
export const onLogLines = (cb: (batch: LogLines) => void): Promise<UnlistenFn> =>
  listen<LogLines>("rt:lines", (e) => cb(e.payload));

/** the watcher's status changed (log found, Roblox started or quit, …) */
export const onWatcherStatus = (cb: (st: WatcherStatus) => void): Promise<UnlistenFn> =>
  listen<WatcherStatus>("rt:status", (e) => cb(e.payload));
