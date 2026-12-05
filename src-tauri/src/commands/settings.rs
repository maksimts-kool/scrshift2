//! App settings, persisted with the Tauri Store plugin (`settings.json` in
//! the app's data folder). The frontend reads and writes them through these
//! commands so the native side (the log watcher) sees the same values.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_store::StoreExt;

use crate::state::AppState;

const STORE: &str = "settings.json";
const KEY: &str = "settings";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Roblox log folder; None = the platform default
    pub log_dir: Option<String>,
    /// look for a new app version at start-up
    pub check_updates: bool,
    pub theme: ThemeMode,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            log_dir: None,
            check_updates: true,
            theme: ThemeMode::System,
        }
    }
}

impl Settings {
    /// blank strings mean "not set"
    fn normalized(mut self) -> Self {
        self.log_dir = self
            .log_dir
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty());
        self
    }
}

/// The saved settings, or the defaults (also for a store that can't be read).
pub fn load(app: &AppHandle) -> Settings {
    app.store(STORE)
        .ok()
        .and_then(|s| s.get(KEY))
        .and_then(|v| serde_json::from_value::<Settings>(v).ok())
        .unwrap_or_default()
        .normalized()
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Settings {
    load(&app)
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: Settings,
) -> Result<Settings, String> {
    let settings = settings.normalized();
    let before = load(&app);
    let store = app.store(STORE).map_err(|e| e.to_string())?;
    store.set(KEY, serde_json::to_value(&settings).map_err(|e| e.to_string())?);
    store.save().map_err(|e| e.to_string())?;
    // a different log folder: a running watcher moves over to it
    if before.log_dir != settings.log_dir {
        super::roblox::restart_if_running(&app, &state, &settings);
    }
    Ok(settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_fill_missing_fields() {
        let s: Settings = serde_json::from_str(r#"{"theme":"dark"}"#).unwrap();
        assert_eq!(
            s,
            Settings {
                theme: ThemeMode::Dark,
                ..Settings::default()
            }
        );
        assert!(s.check_updates);
    }

    #[test]
    fn camel_case_round_trip() {
        let s = Settings {
            log_dir: Some("/logs".into()),
            check_updates: false,
            theme: ThemeMode::Light,
        };
        let v = serde_json::to_value(&s).unwrap();
        assert_eq!(
            v,
            serde_json::json!({"logDir": "/logs", "checkUpdates": false, "theme": "light"})
        );
        assert_eq!(serde_json::from_value::<Settings>(v).unwrap(), s);
    }

    #[test]
    fn blank_log_dir_is_unset() {
        let s = Settings {
            log_dir: Some("   ".into()),
            ..Settings::default()
        };
        assert_eq!(s.normalized().log_dir, None);
    }
}
