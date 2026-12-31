//! The commands that give skills what the window itself can't reach.

use crate::chat::Chat;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use stella_device::files::{File, Folder};
use stella_device::mcp::{Connection, Keys, Server};
use stella_device::{lan, system, web};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// The settings of this scope can only be changed by the commands below, which ask the user first.
const SERVERS: &str = "mcp";

#[derive(Default)]
pub struct Servers(Mutex<HashMap<String, Arc<Connection>>>);

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn setting(scope: String, key: String, chat: State<'_, Chat>) -> Result<Option<Value>, String> {
    chat.with_store(move |store| store.setting(&scope, &key)).await
}

#[tauri::command]
pub async fn set_setting(scope: String, key: String, value: Option<Value>, chat: State<'_, Chat>) -> Result<(), String> {
    if scope == SERVERS {
        return Err("Servers are added on the Hub page.".into());
    }
    chat.with_store(move |store| store.set_setting(&scope, &key, value.as_ref())).await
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

/// The keys of MCP servers never go back to the window.
fn for_skills(key: &str) -> Result<(), String> {
    if key.starts_with("mcp.") { Err("That key belongs to a server.".into()) } else { Ok(()) }
}

#[tauri::command]
pub async fn secret(key: String) -> Result<Option<String>, String> {
    for_skills(&key)?;
    blocking(move || read_secret(&key)).await
}

#[tauri::command]
pub async fn set_secret(key: String, value: Option<String>) -> Result<(), String> {
    for_skills(&key)?;
    blocking(move || write_secret(&key, value.as_deref())).await
}

/// Documents/Stella, where the user can see and add files.
fn folder(app: &AppHandle) -> Result<Folder, String> {
    let documents = app.path().document_dir().or_else(|_| app.path().home_dir()).map_err(|error| error.to_string())?;
    Folder::open(documents.join("Stella"))
}

#[tauri::command]
pub async fn files(app: AppHandle) -> Result<Vec<File>, String> {
    blocking(move || folder(&app)?.list()).await
}

#[tauri::command]
pub async fn read_file(path: String, app: AppHandle) -> Result<tauri::ipc::Response, String> {
    blocking(move || folder(&app)?.read(&path)).await.map(tauri::ipc::Response::new)
}

#[tauri::command]
pub async fn write_file(path: String, bytes: Vec<u8>, app: AppHandle) -> Result<(), String> {
    blocking(move || folder(&app)?.write(&path, &bytes)).await
}

#[tauri::command]
pub async fn delete_file(path: String, app: AppHandle) -> Result<(), String> {
    blocking(move || folder(&app)?.delete(&path)).await
}

#[tauri::command]
pub async fn system_info() -> Result<system::Info, String> {
    blocking(system::info).await
}

#[tauri::command]
pub async fn lan_tcp(host: String, port: u16, data: Vec<u8>) -> Result<Vec<u8>, String> {
    lan::tcp(&host, port, &data).await
}

#[tauri::command]
pub async fn lan_broadcast(port: u16, data: Vec<u8>, ms: u64) -> Result<Vec<lan::Reply>, String> {
    lan::broadcast(port, &data, ms).await
}

#[tauri::command]
pub async fn read_page(url: String) -> Result<web::Page, String> {
    web::read(&url).await
}

#[derive(serde::Serialize)]
pub struct Added {
    name: String,
    server: Server,
}

#[tauri::command]
pub async fn servers(chat: State<'_, Chat>) -> Result<Vec<Added>, String> {
    let all = chat.with_store(|store| store.settings(SERVERS)).await?;
    Ok(all.into_iter().filter_map(|(name, value)| Some(Added { name, server: serde_json::from_value(value).ok()? })).collect())
}

/// Asks with a window of the system, which no text from a model or a server can answer. False if the user said no.
#[tauri::command]
pub async fn add_server(name: String, server: Server, keys: Keys, app: AppHandle, chat: State<'_, Chat>, running: State<'_, Servers>) -> Result<bool, String> {
    let name = name.trim().to_string();
    if name.is_empty() || name.len() > 60 || name.contains(char::is_control) {
        return Err("Give the server a short name.".into());
    }
    let what = server.describe()?;
    let question = match server {
        Server::Program { .. } => format!("Stella will run this program, which can do everything you can do on this computer:\n\n{what}\n\nOnly add servers that you trust."),
        Server::Web { .. } => format!("Stella will send requests, and what you write in them, to:\n\n{what}\n\nOnly add servers that you trust."),
    };
    let title = format!("Add {name}?");
    let agreed = blocking(move || {
        let buttons = MessageDialogButtons::OkCancelCustom("Add server".into(), "Cancel".into());
        Ok(app.dialog().message(question).title(title).kind(MessageDialogKind::Warning).buttons(buttons).blocking_show())
    })
    .await?;
    if !agreed {
        return Ok(false);
    }
    let secret = format!("mcp.{name}");
    let keys = if keys.is_empty() { None } else { Some(serde_json::to_string(&keys).map_err(|error| error.to_string())?) };
    blocking(move || write_secret(&secret, keys.as_deref())).await?;
    let value = serde_json::to_value(&server).map_err(|error| error.to_string())?;
    running.0.lock().unwrap().remove(&name);
    chat.with_store(move |store| store.set_setting(SERVERS, &name, Some(&value))).await?;
    Ok(true)
}

#[tauri::command]
pub async fn remove_server(name: String, chat: State<'_, Chat>, running: State<'_, Servers>) -> Result<(), String> {
    running.0.lock().unwrap().remove(&name);
    let secret = format!("mcp.{name}");
    blocking(move || write_secret(&secret, None)).await?;
    chat.with_store(move |store| store.set_setting(SERVERS, &name, None)).await
}

/// Carries one message to a server that the user has added. The first message starts it.
#[tauri::command]
pub async fn ask_server(name: String, message: Value, chat: State<'_, Chat>, running: State<'_, Servers>) -> Result<Value, String> {
    let first = message["method"] == "initialize";
    let open = running.0.lock().unwrap().get(&name).cloned();
    let link = match open {
        Some(link) if !first => link,
        _ if !first => return Err("The server has stopped.".into()),
        _ => {
            let wanted = name.clone();
            let saved = chat.with_store(move |store| store.setting(SERVERS, &wanted)).await?.ok_or("There is no such server.")?;
            let server: Server = serde_json::from_value(saved).map_err(|error| error.to_string())?;
            let secret = format!("mcp.{name}");
            // A computer without a key store can still use servers that need no key.
            let keys = blocking(move || Ok(read_secret(&secret).ok().flatten())).await?;
            let keys: Keys = keys.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
            let link = Arc::new(Connection::open(&server, keys).await?);
            running.0.lock().unwrap().insert(name.clone(), link.clone());
            link
        }
    };
    let answer = link.send(&message).await;
    if answer.is_err() {
        // The next use starts it again.
        running.0.lock().unwrap().remove(&name);
    }
    answer
}
