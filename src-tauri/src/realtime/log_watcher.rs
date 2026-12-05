//! Follows the newest Roblox log as Roblox writes it.
//!
//! A background thread watches the log folders with `notify` (a new log file
//! appears when Roblox starts, the current one grows as announcements play)
//! and falls back to polling once a second, since some file systems and
//! Wine/Flatpak setups don't deliver change events for a file another process
//! keeps open. New complete lines that real-time mode can use are kept for
//! the current file (so a reloaded frontend can catch up with
//! [`LogWatcher::lines`]) and handed to the `on_event` callback as they come.
//!
//! When Roblox opens a newer log, or the current one is truncated in place,
//! the watcher starts over and bumps [`WatcherStatus::generation`].

use std::collections::VecDeque;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;

use super::log_discovery::{find_latest_log, mtime_ms};
use super::process::is_roblox_running;

/// how often the file is read even without a change event
const POLL: Duration = Duration::from_secs(1);
/// how often the folders are rescanned without a change event, and the process list checked
const RESCAN_MS: u64 = 5_000;
/// log written this recently = Roblox is running, whatever the process list says
const FRESH_MS: u64 = 60_000;
/// log untouched this long = Roblox probably closed (same as the frontend's)
const STALE_MS: u64 = 3 * 60_000;
/// relevant lines kept for the current file
const MAX_LINES: usize = 100_000;
/// most bytes read in one go (a fresh, huge log is read over several ticks)
const MAX_READ: u64 = 32 * 1024 * 1024;

/// What the watcher reports to the frontend (`rt_status`, `rt:status`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatcherStatus {
    pub watching: bool,
    pub log_file: Option<String>,
    pub log_dirs: Vec<String>,
    pub mtime_ms: Option<u64>,
    pub roblox: Option<bool>,
    pub error: Option<String>,
    pub generation: u64,
}

/// A batch of relevant log lines (`rt_lines`, `rt:lines`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogLines {
    pub generation: u64,
    pub log_file: Option<String>,
    /// position of the first line among all relevant lines of this
    /// generation, so a reader can drop lines it already has and notice gaps
    pub from: u64,
    pub lines: Vec<String>,
}

/// Generations are unique for the whole process, so a restarted watcher can
/// never be mistaken for the one before it.
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn next_generation() -> u64 {
    GENERATION.fetch_add(1, Ordering::Relaxed) + 1
}

/// What the watcher thread tells its owner.
#[derive(Debug, Clone)]
pub enum WatchEvent {
    /// new lines; a batch with a new generation replaces everything before it
    Lines(LogLines),
    /// the status changed (beyond the log's modification time)
    Status(WatcherStatus),
}

/// Is this a line real-time mode uses? Announcements, joining/leaving a
/// server, the signed-in user and SCR's own start-up line; the parser in
/// `src/core/realtime/parser.ts` decides what each one means.
pub fn is_relevant(line: &str) -> bool {
    if !line.contains("[FLog::") {
        return false;
    }
    line.contains(" announcement on ")
        || line.contains("! Joining game")
        || line.contains("[SCR_SETUP]")
        || line.contains("SCR Version")
        || line.contains("Disconnect")
        || line.to_ascii_lowercase().contains("placeid:")
}

/// Is Roblox running: a log still being written says yes, else the process
/// list, else a log that isn't stale yet.
pub fn roblox_now(mtime_ms: Option<u64>, process_seen: Option<bool>, now_ms: u64) -> Option<bool> {
    if let Some(m) = mtime_ms {
        if now_ms.saturating_sub(m) < FRESH_MS {
            return Some(true);
        }
    }
    if process_seen.is_some() {
        return process_seen;
    }
    mtime_ms.map(|m| now_ms.saturating_sub(m) <= STALE_MS)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

// ---------- following one file ----------

/// Reads complete lines appended to one file, remembering where it got to.
#[derive(Debug, Default)]
pub struct LogTail {
    file: Option<PathBuf>,
    offset: u64,
    /// an unfinished last line, waiting for its newline
    partial: Vec<u8>,
    generation: u64,
    /// the most recent relevant lines (at most MAX_LINES)
    lines: VecDeque<String>,
    /// relevant lines read in this generation, including ones dropped from `lines`
    total: u64,
    mtime_ms: Option<u64>,
}

/// What one read found.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct ReadOutcome {
    /// the file shrank: everything read before no longer applies
    pub reset: bool,
    /// position of the first new line in this generation
    pub from: u64,
    pub lines: Vec<String>,
}

impl LogTail {
    pub fn file(&self) -> Option<&Path> {
        self.file.as_deref()
    }

    pub fn generation(&self) -> u64 {
        self.generation
    }

    pub fn mtime_ms(&self) -> Option<u64> {
        self.mtime_ms
    }

    /// Every relevant line read from the current file so far.
    pub fn snapshot(&self) -> LogLines {
        LogLines {
            generation: self.generation,
            log_file: self.file.as_ref().map(|f| f.display().to_string()),
            from: self.total - self.lines.len() as u64,
            lines: self.lines.iter().cloned().collect(),
        }
    }

    /// Start over on `file` (from its beginning).
    pub fn switch_to(&mut self, file: PathBuf) {
        self.file = Some(file);
        self.restart();
    }

    fn restart(&mut self) {
        self.offset = 0;
        self.partial.clear();
        self.lines.clear();
        self.total = 0;
        self.mtime_ms = None;
        self.generation = next_generation();
    }

    /// Read what was appended since the last call.
    pub fn read_new(&mut self) -> io::Result<ReadOutcome> {
        let mut out = ReadOutcome::default();
        let Some(path) = self.file.clone() else {
            return Ok(out);
        };
        let mut file = File::open(&path)?;
        let len = file.metadata()?.len();
        self.mtime_ms = mtime_ms(&path);
        if len < self.offset {
            // truncated or rewritten in place: start over
            self.restart();
            self.mtime_ms = mtime_ms(&path);
            out.reset = true;
        }
        out.from = self.total;
        if len == self.offset {
            return Ok(out);
        }
        file.seek(SeekFrom::Start(self.offset))?;
        let want = (len - self.offset).min(MAX_READ);
        let mut buf = Vec::with_capacity(want as usize);
        file.take(want).read_to_end(&mut buf)?;
        self.offset += buf.len() as u64;

        self.partial.extend_from_slice(&buf);
        let Some(last_nl) = self.partial.iter().rposition(|&b| b == b'\n') else {
            return Ok(out);
        };
        let rest = self.partial.split_off(last_nl + 1);
        let complete = std::mem::replace(&mut self.partial, rest);
        for raw in complete.split(|&b| b == b'\n') {
            let raw = raw.strip_suffix(b"\r").unwrap_or(raw);
            if raw.is_empty() {
                continue;
            }
            let line = String::from_utf8_lossy(raw);
            if is_relevant(&line) {
                out.lines.push(line.into_owned());
            }
        }
        out.from = self.total;
        self.total += out.lines.len() as u64;
        for line in &out.lines {
            if self.lines.len() == MAX_LINES {
                self.lines.pop_front();
            }
            self.lines.push_back(line.clone());
        }
        Ok(out)
    }
}

// ---------- the background watcher ----------

struct Inner {
    dirs: Vec<PathBuf>,
    tail: LogTail,
    error: Option<String>,
    process_seen: Option<bool>,
    watching: bool,
}

impl Inner {
    fn status(&self, now: u64) -> WatcherStatus {
        WatcherStatus {
            watching: self.watching,
            log_file: self.tail.file().map(|f| f.display().to_string()),
            log_dirs: self.dirs.iter().map(|d| d.display().to_string()).collect(),
            mtime_ms: self.tail.mtime_ms(),
            roblox: roblox_now(self.tail.mtime_ms(), self.process_seen, now),
            error: self.error.clone(),
            generation: self.tail.generation(),
        }
    }
}

enum Msg {
    /// something changed in a watched folder
    Changed,
    Stop,
}

/// Watches `dirs` for the newest Roblox log until dropped or [`stop`](Self::stop)ped.
pub struct LogWatcher {
    inner: Arc<Mutex<Inner>>,
    tx: Sender<Msg>,
    thread: Option<JoinHandle<()>>,
}

impl LogWatcher {
    /// Start watching; `on_event` is called from the watcher thread.
    pub fn start<F>(dirs: Vec<PathBuf>, on_event: F) -> Self
    where
        F: Fn(WatchEvent) + Send + 'static,
    {
        let inner = Arc::new(Mutex::new(Inner {
            dirs: dirs.clone(),
            tail: LogTail::default(),
            error: None,
            process_seen: None,
            watching: true,
        }));
        let (tx, rx) = mpsc::channel::<Msg>();
        let fs_tx = tx.clone();
        let thread_inner = inner.clone();
        let thread = std::thread::Builder::new()
            .name("roblox-log-watcher".into())
            .spawn(move || {
                // change events only wake the loop; the loop does the reading
                let mut notifier: Option<RecommendedWatcher> =
                    notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
                        if res.is_ok() {
                            let _ = fs_tx.send(Msg::Changed);
                        }
                    })
                    .ok();
                let mut watched: Vec<PathBuf> = Vec::new();
                let mut last_probe: Option<u64> = None;
                let mut last_status: Option<WatcherStatus> = None;
                // a change event: a new log may have appeared, look for it now
                let mut changed = true;
                loop {
                    let now = now_ms();
                    let probe = last_probe.is_none_or(|t| now.saturating_sub(t) >= RESCAN_MS);
                    if probe {
                        last_probe = Some(now);
                        // folders that didn't exist before (Roblox never run yet)
                        if let Some(n) = notifier.as_mut() {
                            for dir in &dirs {
                                if !watched.contains(dir)
                                    && dir.is_dir()
                                    && n.watch(dir, RecursiveMode::NonRecursive).is_ok()
                                {
                                    watched.push(dir.clone());
                                }
                            }
                        }
                        let seen = is_roblox_running();
                        lock(&thread_inner).process_seen = seen;
                    }
                    let events = tick(&thread_inner, probe || changed, now);
                    for e in events {
                        if let WatchEvent::Status(st) = &e {
                            // the modification time alone changes with every line
                            let mut cmp = st.clone();
                            cmp.mtime_ms = None;
                            if last_status.as_ref() == Some(&cmp) {
                                continue;
                            }
                            last_status = Some(cmp);
                        }
                        on_event(e);
                    }
                    changed = false;
                    match rx.recv_timeout(POLL) {
                        Ok(Msg::Stop) | Err(RecvTimeoutError::Disconnected) => break,
                        Err(RecvTimeoutError::Timeout) => {}
                        Ok(Msg::Changed) => {
                            changed = true;
                            // a burst of change events is one read
                            while let Ok(m) = rx.try_recv() {
                                if matches!(m, Msg::Stop) {
                                    return;
                                }
                            }
                        }
                    }
                }
            })
            .expect("spawn log watcher thread");
        Self {
            inner,
            tx,
            thread: Some(thread),
        }
    }

    pub fn status(&self) -> WatcherStatus {
        lock(&self.inner).status(now_ms())
    }

    /// Every relevant line read from the current log so far.
    pub fn lines(&self) -> LogLines {
        lock(&self.inner).tail.snapshot()
    }

    pub fn dirs(&self) -> Vec<PathBuf> {
        lock(&self.inner).dirs.clone()
    }

    /// Stop the thread and wait for it.
    pub fn stop(&mut self) {
        let _ = self.tx.send(Msg::Stop);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
        lock(&self.inner).watching = false;
    }
}

impl Drop for LogWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

fn lock(inner: &Mutex<Inner>) -> MutexGuard<'_, Inner> {
    // a panicked tick must not take the watcher down with it
    inner.lock().unwrap_or_else(|p| p.into_inner())
}

/// One round: maybe switch to a newer log, read what was appended.
fn tick(inner: &Mutex<Inner>, rescan: bool, now: u64) -> Vec<WatchEvent> {
    let mut g = lock(inner);
    let mut events = Vec::new();
    let mut switched = false;
    if rescan || g.tail.file().is_none() {
        if let Some(latest) = find_latest_log(&g.dirs) {
            if g.tail.file() != Some(latest.file.as_path()) {
                g.tail.switch_to(latest.file);
                switched = true;
            }
        }
    }
    match g.tail.read_new() {
        Ok(outcome) => {
            g.error = None;
            if switched || outcome.reset || !outcome.lines.is_empty() {
                let snap_lines = LogLines {
                    generation: g.tail.generation(),
                    log_file: g.tail.file().map(|f| f.display().to_string()),
                    from: outcome.from,
                    lines: outcome.lines,
                };
                events.push(WatchEvent::Lines(snap_lines));
            }
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            // the log was deleted: look again next round
            g.tail = LogTail {
                generation: next_generation(),
                ..LogTail::default()
            };
            g.error = None;
        }
        Err(e) => g.error = Some(e.to_string()),
    }
    events.push(WatchEvent::Status(g.status(now)));
    events
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, OpenOptions};
    use std::io::Write;

    const ONBOARD: &str = "2026-12-03T21:10:22.520Z,52.0,d13176c0,6,Info [FLog::CreatorOutput] Playing onboard announcement on {718996f4-31cf-4859-88fe-1215607f2549}: ThisIs/Beechley/./TrainFor/Stepford Bay";
    const STATION: &str = "2026-12-03T21:09:38.036Z,52.0,d13176c0,6,Info [FLog::CreatorOutput] Playing station announcement on Beechley: Platform3/ForThe/Number21/Number10/MetroTo/Stepford Bay";
    const JOIN: &str = "2026-12-03T21:08:48.392Z,2.39,d13176c0,6 [FLog::Output] ! Joining game 'c41e2f7a' place 696347899 at 10.34.1.142";
    const NOISE: &str = "2026-12-03T21:08:49.000Z,2.4,d13176c0,6 [FLog::Graphics] Frame rate 60";

    fn append(path: &Path, text: &str) {
        let mut f = OpenOptions::new().create(true).append(true).open(path).unwrap();
        f.write_all(text.as_bytes()).unwrap();
    }

    #[test]
    fn relevant_lines() {
        assert!(is_relevant(ONBOARD));
        assert!(is_relevant(STATION));
        assert!(is_relevant(JOIN));
        assert!(is_relevant(
            "2026-12-03T21:08:50Z,3.0,x,6 [FLog::Output] Joined game placeid:696347899, userid:123"
        ));
        assert!(is_relevant(
            "2026-12-03T21:08:52.440Z,5,x,6 [FLog::CreatorOutput] [SCR_SETUP]: Initialisation Started"
        ));
        assert!(is_relevant(
            "2026-12-03T22:00:00Z,9,x,6 [FLog::Network] Client:Disconnect 1"
        ));
        assert!(!is_relevant(NOISE));
        assert!(!is_relevant("Playing onboard announcement on {x}: but no FLog channel"));
    }

    #[test]
    fn roblox_running() {
        let now = 10 * 60_000;
        // fresh log beats the process list
        assert_eq!(roblox_now(Some(now - 1_000), Some(false), now), Some(true));
        // quiet log: the process list decides
        assert_eq!(roblox_now(Some(now - 120_000), Some(false), now), Some(false));
        assert_eq!(roblox_now(Some(now - 120_000), Some(true), now), Some(true));
        // no process info: a log not stale yet still counts
        assert_eq!(roblox_now(Some(now - 120_000), None, now), Some(true));
        assert_eq!(roblox_now(Some(now - 240_000), None, now), Some(false));
        assert_eq!(roblox_now(None, None, now), None);
    }

    #[test]
    fn tail_reads_complete_relevant_lines() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a_Player.log");
        append(&path, &format!("{JOIN}\r\n{NOISE}\n{ONBOARD}\n{STATION}"));
        let mut tail = LogTail::default();
        tail.switch_to(path.clone());
        assert!(tail.generation() > 0);

        let first = tail.read_new().unwrap();
        assert!(!first.reset);
        assert_eq!(first.from, 0);
        // the station line has no newline yet: held back, CRLF stripped
        assert_eq!(first.lines, vec![JOIN.to_string(), ONBOARD.to_string()]);
        let none = tail.read_new().unwrap();
        assert_eq!((none.reset, none.from, none.lines.len()), (false, 2, 0));

        append(&path, "\n");
        let next = tail.read_new().unwrap();
        assert_eq!((next.from, next.lines), (2, vec![STATION.to_string()]));
        let snap = tail.snapshot();
        assert_eq!((snap.from, snap.lines.len()), (0, 3));
        assert!(tail.mtime_ms().is_some());
    }

    #[test]
    fn tail_starts_over_on_truncation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a_Player.log");
        append(&path, &format!("{JOIN}\n{ONBOARD}\n"));
        let mut tail = LogTail::default();
        tail.switch_to(path.clone());
        tail.read_new().unwrap();
        let before = tail.generation();

        fs::write(&path, format!("{STATION}\n")).unwrap();
        let out = tail.read_new().unwrap();
        assert!(out.reset);
        assert_eq!((out.from, out.lines), (0, vec![STATION.to_string()]));
        assert!(tail.generation() > before);
        assert_eq!(tail.snapshot().lines, vec![STATION.to_string()]);
    }

    #[test]
    fn tail_without_file() {
        let mut tail = LogTail::default();
        assert_eq!(tail.read_new().unwrap(), ReadOutcome::default());
        let gone = tempfile::tempdir().unwrap().path().join("gone.log");
        tail.switch_to(gone);
        assert_eq!(tail.read_new().unwrap_err().kind(), io::ErrorKind::NotFound);
    }

    /// waits for watcher events until `done` says enough
    fn collect(
        rx: &mpsc::Receiver<WatchEvent>,
        mut done: impl FnMut(&[WatchEvent]) -> bool,
    ) -> Vec<WatchEvent> {
        let mut got = Vec::new();
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        while std::time::Instant::now() < deadline {
            if let Ok(e) = rx.recv_timeout(Duration::from_millis(100)) {
                got.push(e);
                if done(&got) {
                    break;
                }
            }
        }
        got
    }

    fn all_lines(events: &[WatchEvent]) -> Vec<String> {
        events
            .iter()
            .filter_map(|e| match e {
                WatchEvent::Lines(l) => Some(l.lines.clone()),
                _ => None,
            })
            .flatten()
            .collect()
    }

    #[test]
    fn watcher_follows_appends_and_newer_logs() {
        let dir = tempfile::tempdir().unwrap();
        let first = dir.path().join("1_Player.log");
        append(&first, &format!("{JOIN}\n"));
        let (tx, rx) = mpsc::channel();
        let mut w = LogWatcher::start(vec![dir.path().to_path_buf()], move |e| {
            let _ = tx.send(e);
        });

        let got = collect(&rx, |ev| !all_lines(ev).is_empty());
        assert_eq!(all_lines(&got), vec![JOIN.to_string()]);
        let st = w.status();
        assert!(st.watching);
        assert_eq!(st.log_file, Some(first.display().to_string()));
        let gen1 = st.generation;
        assert_eq!(st.roblox, Some(true), "a log written just now means Roblox is running");

        append(&first, &format!("{NOISE}\n{ONBOARD}\n"));
        let got = collect(&rx, |ev| !all_lines(ev).is_empty());
        assert_eq!(all_lines(&got), vec![ONBOARD.to_string()]);
        assert!(got.iter().any(|e| matches!(e, WatchEvent::Lines(l) if l.from == 1)));
        assert_eq!(w.lines().lines, vec![JOIN.to_string(), ONBOARD.to_string()]);

        // Roblox starts again: a newer log takes over with a new generation
        std::thread::sleep(Duration::from_millis(20));
        let second = dir.path().join("2_Player.log");
        append(&second, &format!("{STATION}\n"));
        let got = collect(&rx, |ev| {
            ev.iter()
                .any(|e| matches!(e, WatchEvent::Lines(l) if l.generation > gen1 && !l.lines.is_empty()))
        });
        assert!(got.iter().any(|e| matches!(e, WatchEvent::Lines(l)
            if l.generation > gen1 && l.from == 0 && l.lines == vec![STATION.to_string()])));
        assert_eq!(w.lines().lines, vec![STATION.to_string()]);
        assert_eq!(w.status().log_file, Some(second.display().to_string()));

        w.stop();
        assert!(!w.status().watching);
    }

    #[test]
    fn watcher_without_logs() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("not-yet");
        let (tx, rx) = mpsc::channel();
        let w = LogWatcher::start(vec![missing.clone()], move |e| {
            let _ = tx.send(e);
        });
        let got = collect(&rx, |ev| ev.iter().any(|e| matches!(e, WatchEvent::Status(_))));
        let Some(WatchEvent::Status(st)) = got.into_iter().find(|e| matches!(e, WatchEvent::Status(_))) else {
            panic!("no status");
        };
        assert!(st.watching);
        assert_eq!(st.log_file, None);
        assert_eq!(st.log_dirs, vec![missing.display().to_string()]);
        assert_eq!(st.error, None);
        assert_eq!(w.dirs(), vec![missing]);
    }
}
