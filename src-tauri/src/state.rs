//! State shared by the Tauri commands.

use std::sync::Mutex;

use crate::realtime::LogWatcher;

#[derive(Default)]
pub struct AppState {
    /// the Roblox log watcher, while real-time mode has it running
    pub watcher: Mutex<Option<LogWatcher>>,
}
