//! Is the Roblox client running on this PC?
//!
//! A quiet log can mean "in SCR, nothing announced" or "Roblox closed"; the
//! process list (read with `sysinfo`) tells the two apart. `None` = can't
//! tell, and the caller goes by the log alone.

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};

/// Process names of a Roblox client: the Windows player (also under
/// Wine/Vinegar, where Linux cuts names at 15 characters), the macOS player
/// and Sober on Linux.
pub fn is_roblox_process(name: &str) -> bool {
    let name = name.trim();
    [
        "RobloxPlayerBeta.exe",
        "RobloxPlayerBeta",
        "RobloxPlayerBet",
        "RobloxPlayer",
        "sober",
    ]
    .iter()
    .any(|n| name.eq_ignore_ascii_case(n))
}

/// Looks through the process list; keeps one `System` so repeated probes
/// don't reallocate it.
pub struct ProcessProbe {
    sys: System,
}

impl Default for ProcessProbe {
    fn default() -> Self {
        Self { sys: System::new() }
    }
}

impl ProcessProbe {
    /// `Some(true)` / `Some(false)` whether a Roblox player process is
    /// running, `None` when the process list can't be read.
    pub fn roblox_running(&mut self) -> Option<bool> {
        self.sys
            .refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
        let procs = self.sys.processes();
        if procs.is_empty() {
            return None;
        }
        Some(
            procs
                .values()
                .any(|p| is_roblox_process(&p.name().to_string_lossy())),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roblox_names() {
        assert!(is_roblox_process("RobloxPlayerBeta.exe"));
        assert!(is_roblox_process("robloxplayerbet"));
        assert!(is_roblox_process("RobloxPlayer"));
        assert!(is_roblox_process("sober\n"));
        assert!(!is_roblox_process("soberania"));
        assert!(!is_roblox_process("RobloxStudioBeta.exe"));
        assert!(!is_roblox_process("bash"));
    }

    #[test]
    fn probe_sees_processes() {
        // this test process itself is running, so the list can't be empty
        assert!(ProcessProbe::default().roblox_running().is_some());
    }
}
