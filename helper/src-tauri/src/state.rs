//! What the helper keeps while it runs, and what it saves between runs.
//!
//! `helper.json` in the app's config folder holds the settings the website
//! can change (log folder, update checks) and the pairing token that
//! authenticates the website to the local API (see `api/security.rs`). The
//! file is only readable by the user on Unix.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

use crate::roblox::discovery::default_log_dirs;
use crate::roblox::{LogLines, LogWatcher, WatchEvent, WatcherStatus};
use crate::updates::UpdateState;

/// Settings the website can read and change (`GET /api/info`, `PUT /api/settings`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Roblox log folder; None = the platform default
    pub log_dir: Option<String>,
    /// look for a new helper version at start-up and every few hours
    pub check_updates: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            log_dir: None,
            check_updates: true,
        }
    }
}

impl Settings {
    /// blank strings mean "not set"
    pub fn normalized(mut self) -> Self {
        self.log_dir = self
            .log_dir
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty());
        self
    }

    /// the folders to look in: the log folder setting, else the platform default
    pub fn log_dirs(&self) -> Vec<PathBuf> {
        match &self.log_dir {
            Some(dir) => vec![PathBuf::from(dir)],
            None => default_log_dirs(),
        }
    }
}

/// `helper.json`
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Saved {
    settings: Settings,
    /// pairing token; empty = make a new one
    token: String,
}

/// A new random pairing token: 32 bytes from the OS, hex-encoded.
pub fn new_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the OS random number generator failed");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// What the watcher tells the API's event stream and the tray.
#[derive(Debug, Clone)]
pub enum HelperEvent {
    Lines(LogLines),
    Status(WatcherStatus),
}

pub struct AppState {
    file: Option<PathBuf>,
    saved: Mutex<Saved>,
    watcher: Mutex<Option<LogWatcher>>,
    events: broadcast::Sender<HelperEvent>,
    pub update: Mutex<UpdateState>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    // a panic elsewhere must not take the helper down with it
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl AppState {
    /// Read `file` (defaults when it's missing or unreadable) and make sure
    /// there is a pairing token. `None` keeps everything in memory (tests).
    pub fn load(file: Option<PathBuf>) -> Arc<Self> {
        let mut saved: Saved = file
            .as_deref()
            .and_then(|f| std::fs::read(f).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        saved.settings = saved.settings.normalized();
        let fresh = saved.token.len() < 32;
        if fresh {
            saved.token = new_token();
        }
        let (events, _) = broadcast::channel(256);
        let state = Arc::new(Self {
            file,
            saved: Mutex::new(saved),
            watcher: Mutex::new(None),
            events,
            update: Mutex::new(UpdateState::new(env!("CARGO_PKG_VERSION"))),
        });
        if fresh {
            if let Err(e) = state.persist() {
                tracing::warn!("couldn't save the new pairing token: {e}");
            }
        }
        state
    }

    fn persist(&self) -> io::Result<()> {
        let Some(file) = &self.file else {
            return Ok(());
        };
        let json = serde_json::to_vec_pretty(&*lock(&self.saved))?;
        write_private(file, &json)
    }

    pub fn settings(&self) -> Settings {
        lock(&self.saved).settings.clone()
    }

    /// Save new settings; a different log folder moves the watcher over.
    pub fn set_settings(&self, next: Settings) -> io::Result<Settings> {
        let next = next.normalized();
        let before = std::mem::replace(&mut lock(&self.saved).settings, next.clone());
        if let Err(e) = self.persist() {
            lock(&self.saved).settings = before;
            return Err(e);
        }
        if before.log_dir != next.log_dir {
            tracing::info!("log folder is now {:?}", next.log_dirs());
            self.start_watcher();
        }
        Ok(next)
    }

    pub fn token(&self) -> String {
        lock(&self.saved).token.clone()
    }

    /// A new pairing token: every site paired so far has to pair again.
    pub fn reset_token(&self) -> io::Result<String> {
        let token = new_token();
        lock(&self.saved).token = token.clone();
        self.persist()?;
        Ok(token)
    }

    /// (Re)start the log watcher on the folders the settings name.
    pub fn start_watcher(&self) {
        let dirs = self.settings().log_dirs();
        let events = self.events.clone();
        let mut guard = lock(&self.watcher);
        // the old watcher stops when dropped, before the new one starts
        *guard = None;
        *guard = Some(LogWatcher::start(dirs, move |event| {
            // no subscribers is fine: a site that connects later catches up
            let _ = events.send(match event {
                WatchEvent::Lines(l) => HelperEvent::Lines(l),
                WatchEvent::Status(s) => HelperEvent::Status(s),
            });
        }));
    }

    pub fn stop_watcher(&self) {
        let watcher = lock(&self.watcher).take();
        drop(watcher);
    }

    pub fn status(&self) -> WatcherStatus {
        match lock(&self.watcher).as_ref() {
            Some(w) => w.status(),
            None => WatcherStatus {
                watching: false,
                log_file: None,
                log_dirs: self
                    .settings()
                    .log_dirs()
                    .iter()
                    .map(|d| d.display().to_string())
                    .collect(),
                mtime_ms: None,
                roblox: None,
                error: None,
                generation: 0,
                in_scr: false,
            },
        }
    }

    /// Every relevant line read from the current log so far.
    pub fn lines(&self) -> LogLines {
        match lock(&self.watcher).as_ref() {
            Some(w) => w.lines(),
            None => LogLines {
                generation: 0,
                log_file: None,
                from: 0,
                lines: Vec::new(),
            },
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<HelperEvent> {
        self.events.subscribe()
    }

    pub fn update_state(&self) -> UpdateState {
        lock(&self.update).clone()
    }

    pub fn set_update_state(&self, f: impl FnOnce(&mut UpdateState)) -> UpdateState {
        let mut g = lock(&self.update);
        f(&mut g);
        g.clone()
    }
}

/// Write `bytes` to `path` so only this user can read it, replacing the
/// file in one step.
fn write_private(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    {
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        use std::io::Write;
        let mut f = opts.open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    std::fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_defaults_and_names() {
        let s: Settings = serde_json::from_str(r#"{"logDir":"  "}"#).unwrap();
        assert_eq!(s.normalized(), Settings::default());
        assert_eq!(
            serde_json::to_value(Settings {
                log_dir: Some("/logs".into()),
                check_updates: false
            })
            .unwrap(),
            serde_json::json!({"logDir": "/logs", "checkUpdates": false})
        );
    }

    #[test]
    fn tokens_are_random_hex() {
        let a = new_token();
        assert_eq!(a.len(), 64);
        assert!(a.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_ne!(a, new_token());
    }

    #[test]
    fn token_and_settings_survive_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("cfg").join("helper.json");
        let first = AppState::load(Some(file.clone()));
        let token = first.token();
        first
            .set_settings(Settings {
                log_dir: Some(" /my/logs ".into()),
                check_updates: false,
            })
            .unwrap();

        let again = AppState::load(Some(file.clone()));
        assert_eq!(again.token(), token);
        assert_eq!(again.settings().log_dir.as_deref(), Some("/my/logs"));
        assert!(!again.settings().check_updates);

        let reset = again.reset_token().unwrap();
        assert_ne!(reset, token);
        assert_eq!(AppState::load(Some(file.clone())).token(), reset);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&file).unwrap().permissions().mode();
            assert_eq!(mode & 0o077, 0, "helper.json must be private");
        }
    }

    #[test]
    fn unreadable_file_starts_fresh() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("helper.json");
        std::fs::write(&file, "not json").unwrap();
        let st = AppState::load(Some(file));
        assert_eq!(st.settings(), Settings::default());
        assert_eq!(st.token().len(), 64);
    }
}
