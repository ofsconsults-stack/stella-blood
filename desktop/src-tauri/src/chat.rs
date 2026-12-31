//! The commands that the window can call.

use crate::engine::{Canceller, GenParams, GenStats, Model, STOP_CANCELLED, STOP_CONTEXT_FULL, STOP_ERROR};
use chat_format::{self as prompt, Message, Part, Splitter};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

const CONTEXT: u32 = 4096;
const MAX_REPLY: u32 = 2048;

struct Inner {
    engines: PathBuf,
    model: Mutex<Option<Model>>,
    /// Separate from `model`, which is locked while a reply is being written.
    canceller: Mutex<Option<Canceller>>,
    stop: AtomicBool,
}

pub struct Chat(Arc<Inner>);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModelView {
    name: String,
    context: u32,
    can_think_longer: bool,
}

#[derive(Serialize, Clone)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Event {
    Thought { text: String },
    Answer { text: String },
    /// The oldest messages no longer fit.
    Forgot { messages: usize },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Done {
    tokens: u32,
    seconds: f64,
    stopped: bool,
    cut_short: bool,
}

impl Inner {
    fn open(&self, path: &Path) -> Result<ModelView, String> {
        let mut slot = lock(&self.model);
        // The old model goes first: both may not fit in memory.
        *lock(&self.canceller) = None;
        *slot = None;
        let model = Model::open(&self.engines, path, CONTEXT)?;
        let view = ModelView {
            name: path.file_stem().unwrap_or_default().to_string_lossy().into_owned(),
            context: model.ctx,
            can_think_longer: prompt::supports_effort(&model.template),
        };
        *lock(&self.canceller) = Some(model.canceller());
        *slot = Some(model);
        Ok(view)
    }

    fn reply(&self, mut messages: Vec<Message>, think_longer: bool, events: Channel<Event>) -> Result<Done, String> {
        let mut slot = lock(&self.model);
        let model = slot.as_mut().ok_or("Open a model first.")?;
        self.stop.store(false, Ordering::SeqCst);
        let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |time| time.subsec_nanos());
        let params = GenParams { max_tokens: MAX_REPLY, seed, temperature: 0.7, top_p: 0.95, top_k: 40 };
        let mut forgotten = 0;
        loop {
            let text = prompt::render(&model.template, &model.bos, &messages, think_longer)?;
            let mut splitter = Splitter::new(&text);
            let mut show = |part, text: &str| {
                let text = text.to_string();
                let event = if part == Part::Thought { Event::Thought { text } } else { Event::Answer { text } };
                if events.send(event).is_err() {
                    // The window is gone, so there is nobody left to write for.
                    self.stop.store(true, Ordering::SeqCst);
                }
            };
            let mut first = None;
            let stats = model.generate(&text, &prompt::STOPS, &params, |piece| {
                first.get_or_insert_with(Instant::now);
                splitter.push(piece, &mut show);
                !self.stop.load(Ordering::SeqCst)
            })?;
            splitter.finish(&mut show);

            if stats.stop == STOP_CONTEXT_FULL && stats.prompt_tokens == 0 {
                // Forget the oldest message after the system message, but never the newest one.
                let oldest = messages.iter().position(|m| m.role != "system").unwrap_or(0);
                if oldest + 1 >= messages.len() {
                    return Err("This message is too long for the model.".into());
                }
                messages.remove(oldest);
                forgotten += 1;
                // Chats start with the user, and some templates insist on it.
                while oldest + 1 < messages.len() && messages[oldest].role == "assistant" {
                    messages.remove(oldest);
                    forgotten += 1;
                }
                continue;
            }
            if forgotten > 0 {
                let _ = events.send(Event::Forgot { messages: forgotten });
            }
            return done(stats, first.map_or(0.0, |start| start.elapsed().as_secs_f64()));
        }
    }
}

fn done(stats: GenStats, seconds: f64) -> Result<Done, String> {
    if stats.stop == STOP_ERROR {
        return Err(format!("The model stopped with error {}.", stats.error));
    }
    Ok(Done {
        tokens: stats.generated_tokens,
        seconds,
        stopped: stats.stop == STOP_CANCELLED,
        cut_short: stats.stop == STOP_CONTEXT_FULL || stats.generated_tokens >= MAX_REPLY,
    })
}

impl Chat {
    pub fn new(engines: PathBuf) -> Chat {
        Chat(Arc::new(Inner { engines, model: Mutex::new(None), canceller: Mutex::new(None), stop: AtomicBool::new(false) }))
    }

    /// Runs slow work away from the window's thread.
    async fn run<T: Send + 'static>(&self, work: impl FnOnce(&Inner) -> Result<T, String> + Send + 'static) -> Result<T, String> {
        let inner = self.0.clone();
        tauri::async_runtime::spawn_blocking(move || work(&inner)).await.map_err(|error| error.to_string())?
    }
}

fn last_model_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|folder| folder.join("last-model.txt"))
}

/// Opens the model given on the command line, or else the one that was used last.
#[tauri::command]
pub async fn start(app: AppHandle, chat: State<'_, Chat>) -> Result<Option<ModelView>, String> {
    let given = std::env::args_os().nth(1).map(PathBuf::from);
    let last = || last_model_file(&app).and_then(|file| fs::read_to_string(file).ok()).map(PathBuf::from).filter(|path| path.exists());
    match given.or_else(last) {
        Some(path) => chat.run(move |inner| inner.open(&path)).await.map(Some),
        None => Ok(None),
    }
}

/// Lets the user pick a file. The window never handles paths itself.
#[tauri::command]
pub async fn choose_model(app: AppHandle, chat: State<'_, Chat>) -> Result<Option<ModelView>, String> {
    let dialog = app.dialog().clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        dialog.file().set_title("Open a model").add_filter("GGUF model", &["gguf"]).blocking_pick_file()
    });
    let Some(file) = picked.await.map_err(|error| error.to_string())? else { return Ok(None) };
    let path = file.into_path().map_err(|error| error.to_string())?;
    let opened = path.clone();
    let view = chat.run(move |inner| inner.open(&opened)).await?;
    if let (Some(file), Some(path)) = (last_model_file(&app), path.to_str()) {
        // Only a convenience for the next start, so a failure doesn't matter.
        let _ = file.parent().map(fs::create_dir_all);
        let _ = fs::write(file, path);
    }
    Ok(Some(view))
}

#[tauri::command]
pub async fn send(messages: Vec<Message>, think_longer: bool, events: Channel<Event>, chat: State<'_, Chat>) -> Result<Done, String> {
    chat.run(move |inner| inner.reply(messages, think_longer, events)).await
}

#[tauri::command]
pub fn stop(chat: State<'_, Chat>) {
    chat.0.stop.store(true, Ordering::SeqCst);
    if let Some(canceller) = *lock(&chat.0.canceller) {
        canceller.cancel();
    }
}
