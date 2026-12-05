//! The local HTTP API the website talks to (Axum + Tokio).
//!
//! [`server`] binds 127.0.0.1, [`security`] decides who may call it (Host,
//! Origin and a pairing token) and [`routes`] are the endpoints.

pub mod routes;
pub mod security;
pub mod server;

use crate::roblox::WatcherStatus;

/// Bumped when the API changes in a way an older website can't handle.
pub const API_VERSION: u32 = 1;

/// What the API asks of the desktop side (Tauri in the app, a mock in tests).
pub trait Host: Send + Sync + 'static {
    /// Show the Roblox log folder (the log itself selected when there is one).
    fn open_log_folder(&self, status: &WatcherStatus) -> Result<(), String>;
    /// Start an update check in the background.
    fn check_update(&self);
    /// Start installing the update a check found; errors if there is none.
    fn install_update(&self) -> Result<(), String>;
}
