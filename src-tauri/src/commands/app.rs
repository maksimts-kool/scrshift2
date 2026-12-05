//! About the app itself.

use serde::Serialize;
use tauri::AppHandle;

use crate::realtime::log_discovery::default_log_dirs;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    /// "windows" | "linux" | "macos"
    pub os: &'static str,
    pub arch: &'static str,
    /// where Roblox logs are looked for unless the log folder setting says otherwise
    pub default_log_dirs: Vec<String>,
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    let pkg = app.package_info();
    AppInfo {
        name: pkg.name.clone(),
        version: pkg.version.to_string(),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        default_log_dirs: default_log_dirs()
            .iter()
            .map(|d| d.display().to_string())
            .collect(),
    }
}
