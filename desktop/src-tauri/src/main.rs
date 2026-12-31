#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod chat;
mod device;
mod engine;
mod library;

use chat::Chat;
use stella_store::Store;
use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let folder = app.path().resource_dir()?.join("engines");
            let data = app.path().app_data_dir()?;
            // The window explains a problem with the data, so it isn't fatal here.
            let store = std::fs::create_dir_all(&data)
                .map_err(|error| format!("Stella could not create the folder for your chats: {error}"))
                .and_then(|()| Store::open(&data.join("stella.db")));
            let chat = Chat::new(folder, store);
            // `stella --check model.gguf` answers one question without a window, to test an installation.
            let mut arguments = std::env::args_os().skip(1);
            if arguments.next().is_some_and(|first| first == "--check") {
                let result = chat.check(&std::path::PathBuf::from(arguments.next().unwrap_or_default()));
                println!("{}", result.as_ref().unwrap_or_else(|error| error));
                std::process::exit(result.is_err() as i32);
            }
            app.manage(chat);
            app.manage(device::Servers::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            chat::start,
            chat::choose_model,
            chat::begin,
            chat::generate,
            chat::stop,
            library::chats,
            library::turns,
            library::rename_chat,
            library::delete_chat,
            library::memories,
            library::add_memory,
            library::edit_memory,
            library::forget,
            library::finish,
            library::agents,
            library::save_agent,
            library::delete_agent,
            device::setting,
            device::set_setting,
            device::secret,
            device::set_secret,
            device::files,
            device::read_file,
            device::write_file,
            device::delete_file,
            device::system_info,
            device::lan_tcp,
            device::lan_broadcast,
            device::read_page,
            device::servers,
            device::add_server,
            device::remove_server,
            device::ask_server,
        ])
        .run(tauri::generate_context!())
        .expect("Stella could not start");
}
