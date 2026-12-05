//! The tray icon: the helper has no window, this menu is all of its UI.
//!
//! ```text
//! SCR Shift Helper 5.0
//! In SCR                       <- what the log watcher sees, kept current
//! ───────────
//! Open Shift Generator
//! Connect website to this helper   <- pairs the site (see api/security.rs)
//! Open Roblox log folder
//! ───────────
//! Check for updates            <- "Install update X and restart" once found
//! Disconnect paired websites   <- new pairing token
//! ───────────
//! Quit
//! ```

use std::sync::Arc;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::broadcast::error::RecvError;

use crate::roblox::WatcherStatus;
use crate::state::{AppState, HelperEvent};
use crate::updates;

/// The website's address (`api::security::SITE_URL` or `SCRSHIFT_SITE_URL`).
pub struct Site(pub String);

/// The update item, whose text follows the update state (the status line is
/// kept current by its own task).
struct TrayItems {
    update: MenuItem<Wry>,
}

/// A version as releases are named: MAJOR.MINOR ("5.0").
pub fn short_version(v: &str) -> &str {
    v.strip_suffix(".0").filter(|s| s.matches('.').count() == 1).unwrap_or(v)
}

/// The status line: what the watcher sees, in a few words.
pub fn summary(st: &WatcherStatus) -> String {
    let text = if !st.watching {
        "Not watching"
    } else if st.error.is_some() {
        "Can't read the Roblox log"
    } else if st.log_file.is_none() {
        "No Roblox log found"
    } else if st.roblox == Some(false) {
        "Roblox closed"
    } else if st.in_scr {
        "In SCR"
    } else {
        "Roblox open, not in SCR"
    };
    text.to_string()
}

fn update_text(state: &AppState) -> (String, bool) {
    let u = state.update_state();
    if u.installing {
        ("Installing update…".into(), false)
    } else if u.checking {
        ("Checking for updates…".into(), false)
    } else if let Some(v) = &u.available {
        (format!("Install update {} and restart", short_version(v)), true)
    } else if u.error.is_some() {
        ("Check for updates (last check failed)".into(), true)
    } else {
        ("Check for updates".into(), true)
    }
}

/// Show the current update state in the menu.
pub fn refresh_update(app: &AppHandle) {
    let (Some(items), Some(state)) = (app.try_state::<TrayItems>(), app.try_state::<Arc<AppState>>())
    else {
        return;
    };
    let (text, enabled) = update_text(&state);
    let _ = items.update.set_text(text);
    let _ = items.update.set_enabled(enabled);
}

pub fn create(app: &AppHandle, state: Arc<AppState>) -> tauri::Result<()> {
    let title = format!("SCR Shift Helper {}", short_version(env!("CARGO_PKG_VERSION")));
    let title = MenuItem::with_id(app, "title", title, false, None::<&str>)?;
    let status = MenuItem::with_id(app, "status", summary(&state.status()), false, None::<&str>)?;
    let open_site = MenuItem::with_id(app, "open-site", "Open Shift Generator", true, None::<&str>)?;
    let connect = MenuItem::with_id(app, "connect", "Connect website to this helper", true, None::<&str>)?;
    let logs = MenuItem::with_id(app, "logs", "Open Roblox log folder", true, None::<&str>)?;
    let (text, enabled) = update_text(&state);
    let update = MenuItem::with_id(app, "update", text, enabled, None::<&str>)?;
    let reset = MenuItem::with_id(app, "reset-pairing", "Disconnect paired websites", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &title,
            &status,
            &PredefinedMenuItem::separator(app)?,
            &open_site,
            &connect,
            &logs,
            &PredefinedMenuItem::separator(app)?,
            &update,
            &reset,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("SCR Shift Helper")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| on_menu(app, event.id.as_ref()));
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.manage(TrayItems { update });

    // keep the status line current
    let mut rx = state.subscribe();
    tauri::async_runtime::spawn(async move {
        let mut last = String::new();
        loop {
            match rx.recv().await {
                Ok(HelperEvent::Status(st)) => {
                    let text = summary(&st);
                    if text != last {
                        let _ = status.set_text(&text);
                        last = text;
                    }
                }
                Ok(HelperEvent::Lines(_)) | Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => break,
            }
        }
    });
    Ok(())
}

fn on_menu(app: &AppHandle, id: &str) {
    let state = app.state::<Arc<AppState>>().inner().clone();
    let site = app.state::<Site>().0.clone();
    let result = match id {
        "open-site" => open_url(app, &format!("{site}/realtime")),
        "connect" => {
            // the fragment never leaves the browser; the site reads and drops it
            tracing::info!("opening the website to pair it");
            open_url(app, &format!("{site}/realtime#pair={}", state.token()))
        }
        "logs" => crate::open_log_folder(app, &state.status()),
        "update" => {
            if state.update_state().available.is_some() {
                updates::install(app, state)
            } else {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    updates::check(&app, &state).await;
                });
                Ok(())
            }
        }
        "reset-pairing" => state
            .reset_token()
            .map(|_| tracing::info!("pairing reset: websites have to connect again"))
            .map_err(|e| e.to_string()),
        "quit" => {
            tracing::info!("quit from the tray");
            app.exit(0);
            Ok(())
        }
        _ => Ok(()),
    };
    if let Err(e) = result {
        tracing::warn!("{id}: {e}");
    }
}

fn open_url(app: &AppHandle, url: &str) -> Result<(), String> {
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn st() -> WatcherStatus {
        WatcherStatus {
            watching: true,
            log_file: Some("/logs/a_Player.log".into()),
            log_dirs: vec!["/logs".into()],
            mtime_ms: Some(1),
            roblox: Some(true),
            error: None,
            generation: 1,
            in_scr: true,
        }
    }

    #[test]
    fn status_line() {
        assert_eq!(summary(&st()), "In SCR");
        assert_eq!(summary(&WatcherStatus { in_scr: false, ..st() }), "Roblox open, not in SCR");
        assert_eq!(summary(&WatcherStatus { roblox: Some(false), ..st() }), "Roblox closed");
        assert_eq!(summary(&WatcherStatus { log_file: None, ..st() }), "No Roblox log found");
        assert_eq!(summary(&WatcherStatus { error: Some("x".into()), ..st() }), "Can't read the Roblox log");
        assert_eq!(summary(&WatcherStatus { watching: false, ..st() }), "Not watching");
    }

    #[test]
    fn versions() {
        assert_eq!(short_version("5.0.0"), "5.0");
        assert_eq!(short_version("5.1.2"), "5.1.2");
        assert_eq!(short_version("5.0"), "5.0");
    }
}
