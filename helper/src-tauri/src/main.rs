// No console window on Windows in release builds: the helper lives in the tray.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    scrshift_helper_lib::run()
}
