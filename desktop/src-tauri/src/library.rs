//! The commands for saved chats and memories.

use crate::chat::Chat;
use serde_json::Value;
use stella_store::{Agent, Chat as Saved, Fact, Learned, Memory, Turn};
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

/// Saves the reply to a question from `begin`.
#[tauri::command]
pub async fn finish(turn: i64, thought: String, answer: String, steps: Value, done: Value, chat: State<'_, Chat>) -> Result<(), String> {
    chat.with_store(move |store| store.answer(turn, thought.trim(), answer.trim(), &steps, &done)).await
}

#[tauri::command]
pub async fn agents(chat: State<'_, Chat>) -> Result<Vec<Agent>, String> {
    chat.with_store(|store| store.agents()).await
}

#[tauri::command]
pub async fn save_agent(id: Option<i64>, data: Value, chat: State<'_, Chat>) -> Result<i64, String> {
    chat.with_store(move |store| store.save_agent(id, &data)).await
}

#[tauri::command]
pub async fn delete_agent(id: i64, chat: State<'_, Chat>) -> Result<(), String> {
    chat.with_store(move |store| store.delete_agent(id)).await
}
