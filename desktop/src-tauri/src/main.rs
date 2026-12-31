#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod chat;
mod engine;

use chat::Chat;
use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let folder = app.path().resource_dir()?.join("engines");
            app.manage(Chat::new(folder));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            chat::start,
            chat::choose_model,
            chat::send,
            chat::stop
        ])
        .run(tauri::generate_context!())
        .expect("Stella could not start");
}
