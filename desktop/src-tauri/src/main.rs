#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod chat;
mod engine;
mod library;

use chat::Chat;
use stella_store::Store;
use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let folder = app.path().resource_dir()?.join("engines");
            let data = app.path().app_data_dir()?;
            // The window explains a problem with the data, so it isn't fatal here.
            let store = std::fs::create_dir_all(&data)
                .map_err(|error| format!("Stella could not create the folder for your chats: {error}"))
                .and_then(|()| Store::open(&data.join("stella.db")));
            app.manage(Chat::new(folder, store));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            chat::start,
            chat::choose_model,
            chat::send,
            chat::stop,
            library::chats,
            library::turns,
            library::rename_chat,
            library::delete_chat,
            library::memories,
            library::add_memory,
            library::edit_memory,
            library::forget,
        ])
        .run(tauri::generate_context!())
        .expect("Stella could not start");
}
