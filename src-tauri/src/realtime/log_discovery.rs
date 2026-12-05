//! Where Roblox keeps its logs, and which one is the newest.
//!
//! | Platform | Roblox log folder |
//! | --- | --- |
//! | Windows | `%LOCALAPPDATA%\Roblox\logs` |
//! | Linux (Sober) | `~/.var/app/org.vinegarhq.Sober/data/sober/appData/logs` |
//! | macOS | `~/Library/Logs/Roblox` |
//!
//! `RT_LOG_DIR` (or the log folder setting) replaces the default.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// The default Roblox log folders for this platform.
pub fn default_log_dirs() -> Vec<PathBuf> {
    if let Some(dir) = std::env::var_os("RT_LOG_DIR").filter(|d| !d.is_empty()) {
        return vec![PathBuf::from(dir)];
    }
    platform_log_dirs(std::env::consts::OS, &|key| std::env::var_os(key).map(PathBuf::from))
}

/// The Roblox log folders for `os`, with environment variables read by `env`.
pub fn platform_log_dirs(os: &str, env: &dyn Fn(&str) -> Option<PathBuf>) -> Vec<PathBuf> {
    let home = env(if os == "windows" { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    match os {
        "windows" => {
            let local = env("LOCALAPPDATA").unwrap_or_else(|| home.join("AppData").join("Local"));
            vec![local.join("Roblox").join("logs")]
        }
        "macos" => vec![home.join("Library").join("Logs").join("Roblox")],
        // Linux: Sober (Flatpak) writes the stock Roblox logs under appData/logs
        _ => vec![home
            .join(".var")
            .join("app")
            .join("org.vinegarhq.Sober")
            .join("data")
            .join("sober")
            .join("appData")
            .join("logs")],
    }
}

/// A log file and when it was last written (ms since the epoch).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FoundLog {
    pub file: PathBuf,
    pub mtime_ms: u64,
}

/// Last modification of `path` in ms since the epoch.
pub fn mtime_ms(path: &Path) -> Option<u64> {
    let modified = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(modified.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

/// Is this file name a Roblox *player* log (Studio logs are skipped)?
pub fn is_player_log(name: &str) -> bool {
    name.ends_with(".log") && !name.to_ascii_lowercase().contains("studio")
}

/// The newest Roblox player log across `dirs`, or `None` when there is none.
pub fn find_latest_log(dirs: &[PathBuf]) -> Option<FoundLog> {
    let mut best: Option<FoundLog> = None;
    for dir in dirs {
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            if !is_player_log(&name.to_string_lossy()) {
                continue;
            }
            let file = entry.path();
            // vanished between read_dir and stat, or not a regular file
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() {
                continue;
            }
            let Some(mtime_ms) = mtime_ms(&file) else { continue };
            if best.as_ref().is_none_or(|b| mtime_ms > b.mtime_ms) {
                best = Some(FoundLog { file, mtime_ms });
            }
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{Duration, SystemTime};

    fn touch(path: &Path, age_secs: u64) {
        fs::write(path, "x\n").unwrap();
        let when = SystemTime::now() - Duration::from_secs(age_secs);
        fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(when)
            .unwrap();
    }

    #[test]
    fn platform_dirs() {
        let env = |key: &str| match key {
            "HOME" => Some(PathBuf::from("/home/p")),
            "USERPROFILE" => Some(PathBuf::from("C:/Users/p")),
            "LOCALAPPDATA" => Some(PathBuf::from("C:/Users/p/AppData/Local")),
            _ => None,
        };
        assert_eq!(
            platform_log_dirs("linux", &env),
            vec![PathBuf::from("/home/p/.var/app/org.vinegarhq.Sober/data/sober/appData/logs")]
        );
        assert_eq!(
            platform_log_dirs("macos", &env),
            vec![PathBuf::from("/home/p/Library/Logs/Roblox")]
        );
        assert_eq!(
            platform_log_dirs("windows", &env),
            vec![PathBuf::from("C:/Users/p/AppData/Local/Roblox/logs")]
        );
        // no LOCALAPPDATA: falls back under the profile
        let bare = |key: &str| (key == "USERPROFILE").then(|| PathBuf::from("C:/Users/p"));
        assert_eq!(
            platform_log_dirs("windows", &bare),
            vec![PathBuf::from("C:/Users/p/AppData/Local/Roblox/logs")]
        );
    }

    #[test]
    fn player_logs_only() {
        assert!(is_player_log("0.701.0.7010806_20261203T210848Z_Player_A1B2C_last.log"));
        assert!(!is_player_log("0.701.0_20261203T210848Z_Studio_A1B2C_last.log"));
        assert!(!is_player_log("notes.txt"));
    }

    #[test]
    fn newest_player_log_wins() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        touch(&a.path().join("old_Player.log"), 600);
        touch(&b.path().join("new_Player.log"), 60);
        touch(&b.path().join("newest_Studio.log"), 1);
        touch(&a.path().join("newest.txt"), 0);
        fs::create_dir(a.path().join("dir.log")).unwrap();
        let dirs = vec![a.path().to_path_buf(), b.path().to_path_buf(), PathBuf::from("/nonexistent")];
        let found = find_latest_log(&dirs).unwrap();
        assert_eq!(found.file, b.path().join("new_Player.log"));
    }

    #[test]
    fn no_logs() {
        let a = tempfile::tempdir().unwrap();
        assert_eq!(find_latest_log(&[a.path().to_path_buf()]), None);
        assert_eq!(find_latest_log(&[]), None);
    }
}
