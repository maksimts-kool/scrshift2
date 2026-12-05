//! Real-time mode: the Roblox log watcher, driven from the frontend.
//!
//! `rt_start` starts following the newest Roblox log; new relevant lines go to
//! the frontend as `rt:lines` events and status changes as `rt:status`
//! (`src/features/realtime/hooks/useRealtime.ts` listens). `rt_lines` returns
//! everything read from the current log so far, so a reloaded window catches up.

use std::path::PathBuf;

use tauri::{AppHandle, Emitter, State};
use tauri_plugin_opener::OpenerExt;

use super::settings::{self, Settings};
use crate::realtime::log_discovery::default_log_dirs;
use crate::realtime::log_watcher::WatchEvent;
use crate::realtime::{LogLines, LogWatcher, WatcherStatus};
use crate::state::AppState;

pub const EVENT_LINES: &str = "rt:lines";
pub const EVENT_STATUS: &str = "rt:status";

/// the folders to look in: the log folder setting, else the platform default
fn log_dirs(settings: &Settings) -> Vec<PathBuf> {
    match &settings.log_dir {
        Some(dir) => vec![PathBuf::from(dir)],
        None => default_log_dirs(),
    }
}

fn spawn(app: &AppHandle, dirs: Vec<PathBuf>) -> LogWatcher {
    let app = app.clone();
    LogWatcher::start(dirs, move |event| {
        // a closed window just misses the event; it catches up with rt_lines
        let _ = match event {
            WatchEvent::Lines(lines) => app.emit(EVENT_LINES, lines),
            WatchEvent::Status(status) => app.emit(EVENT_STATUS, status),
        };
    })
}

fn stopped_status(dirs: &[PathBuf]) -> WatcherStatus {
    WatcherStatus {
        watching: false,
        log_file: None,
        log_dirs: dirs.iter().map(|d| d.display().to_string()).collect(),
        mtime_ms: None,
        roblox: None,
        error: None,
        generation: 0,
    }
}

/// Move a running watcher to the folders `settings` names.
pub fn restart_if_running(app: &AppHandle, state: &AppState, settings: &Settings) {
    let mut guard = state.watcher.lock().unwrap_or_else(|p| p.into_inner());
    if guard.is_some() {
        // dropping the old watcher stops its thread
        *guard = Some(spawn(app, log_dirs(settings)));
    }
}

/// Start following the Roblox log (idempotent).
#[tauri::command]
pub fn rt_start(app: AppHandle, state: State<'_, AppState>) -> WatcherStatus {
    let dirs = log_dirs(&settings::load(&app));
    let mut guard = state.watcher.lock().unwrap_or_else(|p| p.into_inner());
    if guard.as_ref().is_none_or(|w| w.dirs() != dirs) {
        *guard = Some(spawn(&app, dirs));
    }
    guard.as_ref().map(|w| w.status()).expect("watcher just started")
}

/// Stop following the log.
#[tauri::command]
pub fn rt_stop(state: State<'_, AppState>) {
    let watcher = state
        .watcher
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .take();
    drop(watcher);
}

#[tauri::command]
pub fn rt_status(app: AppHandle, state: State<'_, AppState>) -> WatcherStatus {
    let guard = state.watcher.lock().unwrap_or_else(|p| p.into_inner());
    match guard.as_ref() {
        Some(w) => w.status(),
        None => stopped_status(&log_dirs(&settings::load(&app))),
    }
}

/// Every relevant line read from the current log so far.
#[tauri::command]
pub fn rt_lines(state: State<'_, AppState>) -> LogLines {
    let guard = state.watcher.lock().unwrap_or_else(|p| p.into_inner());
    match guard.as_ref() {
        Some(w) => w.lines(),
        None => LogLines {
            generation: 0,
            log_file: None,
            from: 0,
            lines: Vec::new(),
        },
    }
}

/// Show the Roblox log folder in the file manager (the log itself selected
/// when there is one).
#[tauri::command]
pub fn open_log_folder(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let status = rt_status(app.clone(), state);
    if let Some(file) = status.log_file {
        return app
            .opener()
            .reveal_item_in_dir(&file)
            .map_err(|e| e.to_string());
    }
    let dir = status
        .log_dirs
        .first()
        .cloned()
        .ok_or_else(|| "no Roblox log folder".to_string())?;
    if !std::path::Path::new(&dir).is_dir() {
        return Err(format!("{dir} doesn't exist yet - start Roblox once"));
    }
    app.opener()
        .open_path(&dir, None::<&str>)
        .map_err(|e| e.to_string())
}
