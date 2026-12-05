//! SCR Shift Helper: the desktop companion of the SCR Virtual Shift
//! Generator website.
//!
//! A browser can't read files on the player's PC, so this tray app does it:
//! it follows the newest Roblox client log ([`roblox`]) and serves the
//! relevant lines to the website over a local HTTP API ([`api`]: Axum on
//! 127.0.0.1, Origin-checked and token-authenticated). It has no window; the
//! tray menu ([`tray`]) is its UI. Updates come through the Tauri Updater
//! ([`updates`]); logs go to `helper.log` in the app's log folder (`tracing`).

pub mod api;
pub mod roblox;
pub mod state;
pub mod tray;
pub mod updates;

use std::fs::{File, OpenOptions};
use std::path::Path;
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Manager, RunEvent};
use tauri_plugin_opener::OpenerExt;
use tracing_subscriber::fmt::writer::MakeWriterExt;
use tracing_subscriber::EnvFilter;

use api::routes::Api;
use api::security::{self, Guard};
use roblox::WatcherStatus;
use state::AppState;

/// the helper's own log is started over beyond this size
const MAX_LOG_BYTES: u64 = 1024 * 1024;

/// Log to stderr and, when it can be opened, `helper.log` in `dir`.
fn init_logging(dir: &Path) {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let file = std::fs::create_dir_all(dir).ok().and_then(|_| {
        let path = dir.join("helper.log");
        if std::fs::metadata(&path).is_ok_and(|m| m.len() > MAX_LOG_BYTES) {
            let _ = std::fs::rename(&path, dir.join("helper.old.log"));
        }
        OpenOptions::new().create(true).append(true).open(path).ok()
    });
    let builder = tracing_subscriber::fmt().with_env_filter(filter).with_ansi(false);
    let _ = match file {
        Some(f) => builder
            .with_writer(std::io::stderr.and(Mutex::<File>::new(f)))
            .try_init(),
        None => builder.with_writer(std::io::stderr).try_init(),
    };
}

/// Show the Roblox log folder in the file manager, the log itself selected
/// when there is one.
pub fn open_log_folder(app: &AppHandle, status: &WatcherStatus) -> Result<(), String> {
    if let Some(file) = &status.log_file {
        return app.opener().reveal_item_in_dir(file).map_err(|e| e.to_string());
    }
    let dir = status
        .log_dirs
        .first()
        .ok_or_else(|| "no Roblox log folder".to_string())?;
    if !Path::new(dir).is_dir() {
        return Err(format!("{dir} doesn't exist yet - start Roblox once"));
    }
    app.opener()
        .open_path(dir, None::<&str>)
        .map_err(|e| e.to_string())
}

/// What the API can do on the desktop.
struct TauriHost {
    app: AppHandle,
    state: Arc<AppState>,
}

impl api::Host for TauriHost {
    fn open_log_folder(&self, status: &WatcherStatus) -> Result<(), String> {
        open_log_folder(&self.app, status)
    }

    fn check_update(&self) {
        let (app, state) = (self.app.clone(), self.state.clone());
        tauri::async_runtime::spawn(async move {
            updates::check(&app, &state).await;
        });
    }

    fn install_update(&self) -> Result<(), String> {
        updates::install(&self.app, self.state.clone())
    }
}

/// The website's address: `SCRSHIFT_SITE_URL` in development, else the
/// deployed site.
fn site_url() -> String {
    std::env::var("SCRSHIFT_SITE_URL")
        .ok()
        .and_then(|u| security::normalize_origin(&u))
        .unwrap_or_else(|| security::SITE_URL.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            // a tray app: no Dock icon on macOS
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            init_logging(&app.path().app_log_dir()?);
            tracing::info!(
                "SCR Shift Helper {} ({} {})",
                env!("CARGO_PKG_VERSION"),
                std::env::consts::OS,
                std::env::consts::ARCH
            );

            // take the port first: if another helper has it, this one isn't needed
            let port = api::server::port();
            let listener = match api::server::bind(port) {
                Ok(l) => l,
                Err(e) => {
                    tracing::error!(
                        "can't listen on 127.0.0.1:{port} ({e}); the helper is probably running already"
                    );
                    std::process::exit(0);
                }
            };

            let state = AppState::load(Some(app.path().app_config_dir()?.join("helper.json")));
            state.start_watcher();
            let site = site_url();
            let origins = security::allowed_origins(
                &site,
                std::env::var("SCRSHIFT_ALLOWED_ORIGINS").ok().as_deref(),
            );
            tracing::info!("accepting requests from {}", origins.join(", "));

            app.manage(state.clone());
            app.manage(tray::Site(site));
            app.manage(updates::PendingUpdate::default());
            tray::create(app.handle(), state.clone())?;

            let api = Arc::new(Api {
                state: state.clone(),
                host: Arc::new(TauriHost {
                    app: app.handle().clone(),
                    state: state.clone(),
                }),
            });
            let guard = Arc::new(Guard {
                origins,
                port,
                state: state.clone(),
            });
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = api::server::serve(listener, api, guard).await {
                    tracing::error!("the API stopped: {e}");
                    handle.exit(1);
                }
            });

            updates::spawn_periodic(app.handle().clone(), state);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while starting the SCR Shift Helper")
        .run(|app, event| match event {
            // there are no windows to close; only Quit (an exit code) ends the helper
            RunEvent::ExitRequested { api, code: None, .. } => api.prevent_exit(),
            RunEvent::Exit => {
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    state.stop_watcher();
                }
                tracing::info!("bye");
            }
            _ => {}
        });
}
