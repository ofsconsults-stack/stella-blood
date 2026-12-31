#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use stella_app::{Access, App, CloudModel, Command, Places, Question, server_name};
use stella_device::mcp::{Keys, Server};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|error| error.to_string())?
}

/// Everything that needs no window of the system. See `Command`.
#[tauri::command]
async fn call(command: Command, events: Channel<Value>, stella: State<'_, App>) -> Result<Value, String> {
    stella.call(command, Arc::new(move |event| events.send(event).is_ok())).await
}

/// Opens the model given on the command line. Null if there is none.
#[tauri::command]
async fn start(stella: State<'_, App>) -> Result<Option<Value>, String> {
    let given = std::env::args_os().nth(1).map(PathBuf::from);
    match given {
        Some(path) => stella.open_file(path).await.map(Some),
        None => Ok(None),
    }
}

/// Lets the user pick a file. The window never handles paths itself.
#[tauri::command]
async fn choose_model(app: AppHandle, stella: State<'_, App>) -> Result<Option<Value>, String> {
    let picked = blocking(move || Ok(app.dialog().file().set_title("Open a model").add_filter("GGUF model", &["gguf"]).blocking_pick_file())).await?;
    let Some(file) = picked else { return Ok(None) };
    let path = file.into_path().map_err(|error| error.to_string())?;
    stella.open_file(path).await.map(Some)
}

fn entry(key: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new("Stella", key).map_err(|error| format!("The key store of this computer can't be used: {error}"))
}

fn read_secret(key: &str) -> Result<Option<String>, String> {
    match entry(key)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!("The key store of this computer can't be used: {error}")),
    }
}

fn write_secret(key: &str, value: Option<&str>) -> Result<(), String> {
    let entry = entry(key)?;
    match value.map_or_else(|| entry.delete_credential(), |value| entry.set_password(value)) {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("The key store of this computer can't be used: {error}")),
    }
}

/// The keys of MCP servers and AI providers never go back to the window.
fn for_skills(key: &str) -> Result<(), String> {
    if key.starts_with("mcp.") || key.starts_with("cloud.") { Err("That key belongs to a server or a provider.".into()) } else { Ok(()) }
}

#[tauri::command]
async fn secret(key: String) -> Result<Option<String>, String> {
    for_skills(&key)?;
    blocking(move || read_secret(&key)).await
}

#[tauri::command]
async fn set_secret(key: String, value: Option<String>) -> Result<(), String> {
    for_skills(&key)?;
    blocking(move || write_secret(&key, value.as_deref())).await
}

/// The key is only saved if the provider accepts it. Returns the models it can use.
#[tauri::command]
async fn connect_cloud(provider: String, access: Access, stella: State<'_, App>) -> Result<Vec<CloudModel>, String> {
    let models = stella.cloud_models(&provider, &access).await?;
    let text = serde_json::to_string(&access).map_err(|error| error.to_string())?;
    blocking(move || write_secret(&format!("cloud.{provider}"), Some(&text))).await?;
    Ok(models)
}

#[tauri::command]
async fn disconnect_cloud(provider: String) -> Result<(), String> {
    blocking(move || write_secret(&format!("cloud.{provider}"), None)).await
}

async fn access(provider: &str) -> Result<Access, String> {
    let key = format!("cloud.{provider}");
    let text = blocking(move || read_secret(&key)).await?;
    Ok(text.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default())
}

#[tauri::command]
async fn cloud_models(provider: String, stella: State<'_, App>) -> Result<Vec<CloudModel>, String> {
    stella.cloud_models(&provider, &access(&provider).await?).await
}

#[tauri::command]
async fn cloud_generate(question: Question, events: Channel<Value>, stella: State<'_, App>) -> Result<Value, String> {
    let access = access(question.provider()).await?;
    stella.cloud_generate(question, &access, Arc::new(move |event| events.send(event).is_ok())).await
}

/// Asks with a window of the system, which no text from a model or a server can answer. False if the user said no.
#[tauri::command]
async fn add_server(name: String, server: Server, keys: Keys, app: AppHandle, stella: State<'_, App>) -> Result<bool, String> {
    server_name(&name)?;
    let what = server.describe()?;
    let question = match server {
        Server::Program { .. } => format!("Stella will run this program, which can do everything you can do on this computer:\n\n{what}\n\nOnly add servers that you trust."),
        Server::Web { .. } => format!("Stella will send requests, and what you write in them, to:\n\n{what}\n\nOnly add servers that you trust."),
    };
    let title = format!("Add {name}?");
    let agreed = blocking(move || {
        let buttons = MessageDialogButtons::OkCancelCustom("Add server".into(), "Cancel".into());
        Ok(app.dialog().message(question).title(title).kind(MessageDialogKind::Warning).buttons(buttons).blocking_show())
    });
    if !agreed.await? {
        return Ok(false);
    }
    let secret = format!("mcp.{name}");
    let keys = if keys.is_empty() { None } else { Some(serde_json::to_string(&keys).map_err(|error| error.to_string())?) };
    blocking(move || write_secret(&secret, keys.as_deref())).await?;
    stella.add_server(name, &server).await.map(|()| true)
}

#[tauri::command]
async fn remove_server(name: String, stella: State<'_, App>) -> Result<(), String> {
    let secret = format!("mcp.{name}");
    blocking(move || write_secret(&secret, None)).await?;
    stella.remove_server(name).await
}

#[tauri::command]
async fn ask_server(name: String, message: Value, stella: State<'_, App>) -> Result<Value, String> {
    let secret = format!("mcp.{name}");
    // A computer without a key store can still use servers that need no key.
    let keys = move || read_secret(&secret).ok().flatten().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
    stella.ask_server(name, &message, keys).await
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let path = app.path();
            // Documents/Stella, where the user can see and add files.
            let files = path.document_dir().or_else(|_| path.home_dir())?.join("Stella");
            let stella = App::new(Places { engines: path.resource_dir()?.join("engines"), data: path.app_data_dir()?, files });
            // `stella --check model.gguf` answers one question without a window, to test an installation.
            let mut arguments = std::env::args_os().skip(1);
            if arguments.next().is_some_and(|first| first == "--check") {
                let result = stella.check(&PathBuf::from(arguments.next().unwrap_or_default()));
                println!("{}", result.as_ref().unwrap_or_else(|error| error));
                std::process::exit(result.is_err() as i32);
            }
            app.manage(stella);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![call, start, choose_model, secret, set_secret, connect_cloud, disconnect_cloud, cloud_models, cloud_generate, add_server, remove_server, ask_server])
        .run(tauri::generate_context!())
        .expect("Stella could not start");
}
