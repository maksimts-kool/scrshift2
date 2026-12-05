//! Is the Roblox client running on this PC?
//!
//! A quiet log can mean "in SCR, nothing announced" or "Roblox closed"; the
//! process list tells the two apart. `None` = can't tell, and the caller
//! goes by the log alone.

/// Linux process names (`/proc/<pid>/comm`, cut at 15 characters) of a Roblox
/// client: Sober, or the Windows player under Wine/Vinegar.
pub fn is_linux_roblox_comm(comm: &str) -> bool {
    let comm = comm.trim();
    ["sober", "RobloxPlayerBet", "RobloxPlayerBeta.exe"]
        .iter()
        .any(|name| comm.eq_ignore_ascii_case(name))
}

/// `tasklist /FO CSV` output lists the Windows player.
pub fn tasklist_has_roblox(output: &str) -> bool {
    output.to_ascii_lowercase().contains("robloxplayerbeta.exe")
}

/// `true` / `false` whether a Roblox player process is running, `None` when
/// that can't be told.
pub fn is_roblox_running() -> Option<bool> {
    imp::is_roblox_running()
}

#[cfg(target_os = "linux")]
mod imp {
    pub fn is_roblox_running() -> Option<bool> {
        let entries = std::fs::read_dir("/proc").ok()?;
        for entry in entries.flatten() {
            let name = entry.file_name();
            if !name.to_string_lossy().bytes().all(|b| b.is_ascii_digit()) {
                continue;
            }
            // exited meanwhile: skip
            let Ok(comm) = std::fs::read_to_string(entry.path().join("comm")) else {
                continue;
            };
            if super::is_linux_roblox_comm(&comm) {
                return Some(true);
            }
        }
        Some(false)
    }
}

#[cfg(target_os = "windows")]
mod imp {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    /// don't flash a console window for every probe
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    pub fn is_roblox_running() -> Option<bool> {
        let out = Command::new("tasklist")
            .args(["/FI", "IMAGENAME eq RobloxPlayerBeta.exe", "/NH", "/FO", "CSV"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        Some(super::tasklist_has_roblox(&String::from_utf8_lossy(&out.stdout)))
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use std::process::Command;

    pub fn is_roblox_running() -> Option<bool> {
        // pgrep exits 1 when nothing matches, >1 on error
        let out = Command::new("pgrep").args(["-x", "RobloxPlayer"]).output().ok()?;
        match out.status.code() {
            Some(0) => Some(true),
            Some(1) => Some(false),
            _ => None,
        }
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
mod imp {
    pub fn is_roblox_running() -> Option<bool> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linux_names() {
        assert!(is_linux_roblox_comm("sober\n"));
        assert!(is_linux_roblox_comm("RobloxPlayerBet"));
        assert!(is_linux_roblox_comm("robloxplayerbeta.exe"));
        assert!(!is_linux_roblox_comm("soberania"));
        assert!(!is_linux_roblox_comm("bash"));
    }

    #[test]
    fn tasklist_output() {
        assert!(tasklist_has_roblox(
            "\"RobloxPlayerBeta.exe\",\"1234\",\"Console\",\"1\",\"512,000 K\"\r\n"
        ));
        assert!(!tasklist_has_roblox(
            "INFO: No tasks are running which match the specified criteria.\r\n"
        ));
    }

    #[test]
    fn probe_does_not_panic() {
        // whatever the answer on this machine, the probe itself must work
        let _ = is_roblox_running();
    }
}
