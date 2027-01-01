//! One model, and the replies that it writes.

use crate::Show;
use crate::engine::{Canceller, GenParams, GenStats, Model, STOP_CANCELLED, STOP_CONTEXT_FULL, STOP_ERROR};
use chat_format::{self as prompt, Call, Message, Part, Splitter};
use serde::Serialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::Instant;

const CONTEXT: u32 = 4096;
const MAX_REPLY: u32 = 2048;

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub struct Chat {
    engines: PathBuf,
    model: Mutex<Option<Model>>,
    /// Separate from `model`, which is locked while a reply is being written.
    canceller: Mutex<Option<Canceller>>,
    pub stop: AtomicBool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModelView {
    /// As in the list of models.
    pub id: String,
    pub name: String,
    context: u32,
    can_think_longer: bool,
    can_use_tools: bool,
}

#[derive(Serialize)]
pub struct Reply {
    pub thought: String,
    pub answer: String,
    pub calls: Vec<Call>,
    /// What a cloud provider sent, if it has to be sent back.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw: Option<Value>,
    /// How many of the oldest messages no longer fitted.
    pub forgot: usize,
    pub done: Done,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Done {
    pub tokens: u32,
    pub seconds: f64,
    pub stopped: bool,
    pub cut_short: bool,
}

impl Chat {
    pub fn new(engines: PathBuf) -> Chat {
        Chat { engines, model: Mutex::new(None), canceller: Mutex::new(None), stop: AtomicBool::new(false) }
    }

    pub fn close(&self) {
        let mut slot = lock(&self.model);
        *lock(&self.canceller) = None;
        *slot = None;
    }

    pub fn open(&self, path: &Path) -> Result<ModelView, String> {
        // The old model goes first: both may not fit in memory.
        self.close();
        let mut slot = lock(&self.model);
        let model = Model::open(&self.engines, path, CONTEXT)?;
        let view = ModelView {
            id: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
            name: path.file_stem().unwrap_or_default().to_string_lossy().into_owned(),
            context: model.ctx,
            can_think_longer: prompt::supports_effort(&model.template),
            can_use_tools: prompt::supports_tools(&model.template),
        };
        *lock(&self.canceller) = Some(model.canceller());
        *slot = Some(model);
        Ok(view)
    }

    pub fn stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(canceller) = *lock(&self.canceller) {
            canceller.cancel();
        }
    }

    pub fn reply(&self, mut messages: Vec<Message>, tools: &[Value], think_longer: bool, events: &Show) -> Result<Reply, String> {
        let mut slot = lock(&self.model);
        let model = slot.as_mut().ok_or("Open a model first.")?;
        self.stop.store(false, Ordering::SeqCst);
        let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |time| time.subsec_nanos());
        let params = GenParams { max_tokens: MAX_REPLY, seed, temperature: 0.7, top_p: 0.95, top_k: 40 };
        let mut forgotten = 0;
        loop {
            let text = prompt::render(&model.template, &model.bos, &messages, tools, think_longer)?;
            let mut splitter = Splitter::new(&text);
            let (mut thought, mut answer, mut calls) = (String::new(), String::new(), String::new());
            let mut show = |part, text: &str| {
                let (saved, kind) = match part {
                    Part::Thought => (&mut thought, "thought"),
                    Part::Answer => (&mut answer, "answer"),
                    Part::Calls => {
                        calls.push_str(text);
                        return;
                    }
                };
                saved.push_str(text);
                if !events(json!({"kind": kind, "text": text})) {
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
                // Forget the oldest question and its answer, but never the newest question or what
                // follows it. Chats start with the user, and some templates insist on it.
                let mut questions = messages.iter().enumerate().filter(|(_, m)| m.role == "user").map(|(i, _)| i);
                let (Some(oldest), Some(second)) = (questions.next(), questions.next()) else {
                    return Err("This is too long for the model.".into());
                };
                messages.drain(oldest..second);
                forgotten += second - oldest;
                continue;
            }
            let done = done(stats, first.map_or(0.0, |start| start.elapsed().as_secs_f64()))?;
            let mut read = prompt::parse_calls(&calls);
            if read.is_empty() && !calls.trim().is_empty() {
                // The model is then told that there is no such tool, and can try again.
                read.push(Call { name: "unreadable".into(), arguments: serde_json::Map::new() });
            }
            return Ok(Reply { thought, answer, calls: read, raw: None, forgot: forgotten, done });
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
