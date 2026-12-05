//! Helper updates through the Tauri Updater.
//!
//! The release feed (`plugins.updater.endpoints` in tauri.conf.json) is asked
//! for a newer version at start-up and every few hours, unless the
//! "check for updates" setting is off, and on demand from the tray or the
//! website. An update is downloaded, verified against the public key in
//! tauri.conf.json, installed, and the helper restarts.

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::state::AppState;

/// how often to look for a new version while the helper runs
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// What the website sees about updates (`GET /api/info`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateState {
    /// this helper's version
    pub current: String,
    /// a newer version, once a check found one
    pub available: Option<String>,
    pub checking: bool,
    pub installing: bool,
    pub error: Option<String>,
    /// when the last check finished, ms since the epoch
    pub checked_at_ms: Option<u64>,
}

impl UpdateState {
    pub fn new(current: &str) -> Self {
        Self {
            current: current.to_string(),
            available: None,
            checking: false,
            installing: false,
            error: None,
            checked_at_ms: None,
        }
    }
}

/// The update a check found, kept until it is installed.
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Check at start-up and every few hours while the setting allows it.
pub fn spawn_periodic(app: AppHandle, state: Arc<AppState>) {
    tauri::async_runtime::spawn(async move {
        loop {
            if state.settings().check_updates {
                check(&app, &state).await;
            }
            tokio::time::sleep(EVERY).await;
        }
    });
}

/// Ask the release feed for a newer version (does nothing while a check or
/// an install is already under way).
pub async fn check(app: &AppHandle, state: &AppState) -> UpdateState {
    let mut started = false;
    state.set_update_state(|u| {
        if !u.checking && !u.installing {
            u.checking = true;
            u.error = None;
            started = true;
        }
    });
    if !started {
        return state.update_state();
    }
    crate::tray::refresh_update(app);

    let found = match app.updater() {
        Ok(updater) => updater.check().await,
        Err(e) => Err(e),
    };
    let result = state.set_update_state(|u| {
        u.checking = false;
        u.checked_at_ms = Some(now_ms());
        match &found {
            Ok(Some(update)) => u.available = Some(update.version.clone()),
            Ok(None) => u.available = None,
            Err(e) => u.error = Some(e.to_string()),
        }
    });
    match found {
        Ok(Some(update)) => {
            tracing::info!("update available: {} (this is {})", update.version, result.current);
            *app.state::<PendingUpdate>().0.lock().unwrap_or_else(|p| p.into_inner()) = Some(update);
        }
        Ok(None) => tracing::info!("up to date ({})", result.current),
        Err(e) => tracing::warn!("update check failed: {e}"),
    }
    crate::tray::refresh_update(app);
    result
}

/// Download and install the update a check found, then restart. Errors when
/// there is nothing to install; otherwise runs in the background.
pub fn install(app: &AppHandle, state: Arc<AppState>) -> Result<(), String> {
    let update = app
        .state::<PendingUpdate>()
        .0
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .take()
        .ok_or_else(|| "no update to install - check for one first".to_string())?;
    state.set_update_state(|u| {
        u.installing = true;
        u.error = None;
    });
    crate::tray::refresh_update(app);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tracing::info!("installing {}", update.version);
        match update.download_and_install(|_, _| {}, || {}).await {
            Ok(()) => {
                tracing::info!("update installed, restarting");
                app.restart();
            }
            Err(e) => {
                tracing::error!("update failed: {e}");
                state.set_update_state(|u| {
                    u.installing = false;
                    u.error = Some(e.to_string());
                });
                crate::tray::refresh_update(&app);
            }
        }
    });
    Ok(())
}
