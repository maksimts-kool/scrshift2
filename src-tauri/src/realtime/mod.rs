//! Roblox log access for real-time mode.
//!
//! SCR's client scripts print every announcement they play to the Roblox
//! output log, which Roblox mirrors to disk. This module finds the newest
//! player log ([`log_discovery`]), follows it as Roblox appends to it
//! ([`log_watcher`], using the `notify` crate with a polling fallback) and
//! tells whether the Roblox client is running at all ([`process`]).
//!
//! Parsing the announcements into trains and station boards happens in the
//! frontend (`src/core/realtime/parser.ts`); this side only hands over the
//! relevant raw lines. Nothing here depends on Tauri, so it is tested on its
//! own (`cargo test`).

pub mod log_discovery;
pub mod log_watcher;
pub mod process;

pub use log_watcher::{LogLines, LogWatcher, WatcherStatus};
