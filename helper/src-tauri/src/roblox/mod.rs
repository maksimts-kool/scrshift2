//! Roblox log access for real-time mode.
//!
//! SCR's client scripts print every announcement they play to the Roblox
//! output log, which Roblox mirrors to disk. This module finds the newest
//! player log ([`discovery`]), follows it as Roblox appends to it
//! ([`watcher`], `notify` change events with a polling fallback), picks out
//! the lines that matter ([`parser`]) and tells whether the Roblox client is
//! running at all ([`process`], `sysinfo`).
//!
//! Nothing here depends on Tauri or the HTTP API, so it is tested on its own.

pub mod discovery;
pub mod parser;
pub mod process;
pub mod watcher;

pub use watcher::{LogLines, LogWatcher, WatchEvent, WatcherStatus};
