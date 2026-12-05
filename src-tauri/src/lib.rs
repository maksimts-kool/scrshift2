//! SCR Virtual Shift Generator, desktop app.
//!
//! The UI is the React frontend in `src/`; this native side gives it what a
//! browser can't: the Roblox client log on this PC (real-time mode), settings
//! and saved progress on disk (Tauri Store) and app updates (Tauri Updater).

mod commands;
pub mod realtime;
mod state;

use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::app::app_info,
            commands::settings::get_settings,
            commands::settings::save_settings,
            commands::roblox::rt_start,
            commands::roblox::rt_stop,
            commands::roblox::rt_status,
            commands::roblox::rt_lines,
            commands::roblox::open_log_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the SCR shift generator");
}
