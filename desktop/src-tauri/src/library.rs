//! The commands for saved chats and memories.

use crate::chat::Chat;
use stella_store::{Chat as Saved, Fact, Learned, Memory, Turn};
use tauri::State;

#[tauri::command]
pub async fn chats(search: String, chat: State<'_, Chat>) -> Result<Vec<Saved>, String> {
    chat.with_store(move |store| store.chats(&search)).await
}

#[tauri::command]
pub async fn turns(id: i64, chat: State<'_, Chat>) -> Result<Vec<Turn>, String> {
    chat.with_store(move |store| store.turns(id)).await
}

#[tauri::command]
pub async fn rename_chat(id: i64, title: String, chat: State<'_, Chat>) -> Result<(), String> {
    chat.with_store(move |store| store.rename_chat(id, &title)).await
}

#[tauri::command]
pub async fn delete_chat(id: i64, chat: State<'_, Chat>) -> Result<(), String> {
    chat.with_store(move |store| store.delete_chat(id)).await
}

#[tauri::command]
pub async fn memories(chat: State<'_, Chat>) -> Result<Vec<Memory>, String> {
    chat.with_store(|store| store.memories()).await
}

/// None if Stella knew this already.
#[tauri::command]
pub async fn add_memory(text: String, chat: State<'_, Chat>) -> Result<Option<Learned>, String> {
    chat.with_store(move |store| store.remember(&Fact { topic: None, text })).await
}

#[tauri::command]
pub async fn edit_memory(id: i64, text: String, chat: State<'_, Chat>) -> Result<(), String> {
    chat.with_store(move |store| store.edit_memory(id, &text)).await
}

#[tauri::command]
pub async fn forget(id: i64, chat: State<'_, Chat>) -> Result<(), String> {
    chat.with_store(move |store| store.forget(id)).await
}
