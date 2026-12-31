//! Stella's native part for phones. The app sends messages as JSON and waits for messages back:
//!
//! `{"id": 1, "command": {"command": "chats", "search": ""}}` leads to any number of `{"id": 1, "event": …}`, and then to one
//! `{"id": 1, "result": …}` or `{"id": 1, "error": "…"}`.
//!
//! `modules/stella-core` in the app has the other side.

use serde::Deserialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use stella_app::{App, Command, Places, Show};
use stella_device::mcp::{Keys, Server};
use stella_device::{download, fetch};

/// The only addresses that skills may reach. Made by tools/skills.ts.
const HOSTS: &str = include_str!("hosts.json");

#[derive(Deserialize)]
pub struct Folders {
    engines: PathBuf,
    data: PathBuf,
    files: PathBuf,
}

/// What only phones have, and what the desktop app does with windows of the system.
#[derive(Deserialize)]
#[serde(tag = "command", rename_all = "snake_case", rename_all_fields = "camelCase")]
enum PhoneCommand {
    /// Opens the model that was used last, if there is one.
    Start,
    Models,
    OpenModel { name: String },
    DeleteModel { name: String },
    /// Goes on where an earlier download of the same file ended.
    Download { name: String, url: String, sha256: String },
    StopDownload,
    /// Takes a file that the user picked into Stella's own folder.
    ImportModel { path: String, name: String },
    Fetch(fetch::Request),
    /// The app has asked the user.
    AddServer { name: String, server: Server },
    RemoveServer { name: String },
    /// The app keeps the keys, and sends them with the message that starts the server.
    AskServer { name: String, message: Value, #[serde(default)] keys: Keys },
}

#[derive(Deserialize)]
#[serde(untagged)]
enum AnyCommand {
    Phone(PhoneCommand),
    Shared(Command),
}

#[derive(Deserialize)]
struct Letter {
    id: i64,
    command: AnyCommand,
}

pub struct Phone {
    app: App,
    models: PathBuf,
    hosts: Vec<String>,
    stop_download: Arc<AtomicBool>,
    runtime: tokio::runtime::Runtime,
    sender: Sender<String>,
    receiver: Mutex<Receiver<String>>,
}

fn text(error: impl ToString) -> String {
    error.to_string()
}

/// Model names come from the internet or from the user's files.
fn model_file(models: &Path, name: &str) -> Result<PathBuf, String> {
    let good = name.len() <= 150 && name.ends_with(".gguf") && !name.starts_with('.') && !name.contains(['/', '\\', '\0', ':']);
    if good { Ok(models.join(name)) } else { Err("A model is a file that ends in .gguf.".into()) }
}

impl Phone {
    pub fn new(folders: Folders) -> Result<Phone, String> {
        let models = folders.data.join("models");
        std::fs::create_dir_all(&models).map_err(|error| format!("Stella could not create the folder for models: {error}"))?;
        let (sender, receiver) = channel();
        Ok(Phone {
            app: App::new(Places { engines: folders.engines, data: folders.data, files: folders.files }),
            models,
            hosts: serde_json::from_str(HOSTS).map_err(text)?,
            stop_download: Arc::default(),
            runtime: tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().map_err(text)?,
            sender,
            receiver: Mutex::new(receiver),
        })
    }

    pub fn send(self: &Arc<Phone>, letter: &[u8]) {
        let letter: Letter = match serde_json::from_slice(letter) {
            Ok(letter) => letter,
            Err(error) => {
                // Without an id nobody can be told, but it is a mistake of the app that tests find.
                let id = serde_json::from_slice::<Value>(letter).map(|value| value["id"].clone()).unwrap_or_default();
                let _ = self.sender.send(json!({"id": id, "error": format!("Stella doesn't know this command: {error}")}).to_string());
                return;
            }
        };
        let (phone, id) = (self.clone(), letter.id);
        self.runtime.spawn(async move {
            let sender = phone.sender.clone();
            let events = Mutex::new(phone.sender.clone());
            let show: Show = Arc::new(move |event| events.lock().is_ok_and(|to| to.send(json!({"id": id, "event": event}).to_string()).is_ok()));
            let result = match letter.command {
                AnyCommand::Shared(command) => phone.app.call(command, show).await,
                AnyCommand::Phone(command) => phone.run(command, show).await,
            };
            let _ = sender.send(match result {
                Ok(value) => json!({"id": id, "result": value}).to_string(),
                Err(error) => json!({"id": id, "error": error}).to_string(),
            });
        });
    }

    /// Waits for the next message to the app.
    pub fn next(&self) -> Option<String> {
        self.receiver.lock().ok()?.recv().ok()
    }

    fn list_models(&self) -> Result<Value, String> {
        let mut found = Vec::new();
        for entry in std::fs::read_dir(&self.models).map_err(text)?.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with(".gguf") {
                found.push(json!({"name": name, "size": entry.metadata().map_or(0, |data| data.len())}));
            }
        }
        found.sort_by_key(|model| model["name"].as_str().unwrap_or_default().to_lowercase());
        Ok(found.into())
    }

    async fn run(&self, command: PhoneCommand, show: Show) -> Result<Value, String> {
        match command {
            PhoneCommand::Start => match self.app.last_model() {
                Some(path) => self.app.open_model(path).await,
                None => Ok(Value::Null),
            },
            PhoneCommand::Models => self.list_models(),
            PhoneCommand::OpenModel { name } => self.app.open_model(model_file(&self.models, &name)?).await,
            PhoneCommand::DeleteModel { name } => {
                let file = model_file(&self.models, &name)?;
                if self.app.last_model().is_some_and(|last| last == file) {
                    self.app.close_model().await?;
                }
                std::fs::remove_file(file).map_err(|error| format!("The model could not be deleted: {error}"))?;
                Ok(Value::Null)
            }
            PhoneCommand::Download { name, url, sha256 } => {
                let file = model_file(&self.models, &name)?;
                self.stop_download.store(false, Ordering::SeqCst);
                let stop = self.stop_download.clone();
                let progress = move |done: u64, total: u64| show(json!({"done": done, "total": total})) && !stop.load(Ordering::SeqCst);
                download::file(&url, &sha256, &file, progress).await.map(Value::Bool)
            }
            PhoneCommand::StopDownload => {
                self.stop_download.store(true, Ordering::SeqCst);
                Ok(Value::Null)
            }
            PhoneCommand::ImportModel { path, name } => {
                let file = model_file(&self.models, &name)?;
                let from = PathBuf::from(path.strip_prefix("file://").unwrap_or(&path));
                let moved = tokio::task::spawn_blocking(move || {
                    // Between two storages of a phone, a file can only be copied.
                    std::fs::rename(&from, &file).or_else(|_| {
                        let part = file.with_extension("part");
                        std::fs::copy(&from, &part).and_then(|_| std::fs::rename(&part, &file)).and_then(|()| std::fs::remove_file(&from))
                    })
                });
                moved.await.map_err(text)?.map_err(|error| format!("The model could not be copied: {error}"))?;
                Ok(Value::Null)
            }
            PhoneCommand::Fetch(request) => serde_json::to_value(fetch::fetch(request, &self.hosts).await?).map_err(text),
            PhoneCommand::AddServer { name, server } => {
                if matches!(server, Server::Program { .. }) {
                    return Err("Phones can only use servers that have a web address.".into());
                }
                self.app.add_server(name, &server).await.map(|()| Value::Null)
            }
            PhoneCommand::RemoveServer { name } => self.app.remove_server(name).await.map(|()| Value::Null),
            PhoneCommand::AskServer { name, message, keys } => self.app.ask_server(name, &message, move || keys).await,
        }
    }
}

static PHONE: OnceLock<Result<Arc<Phone>, String>> = OnceLock::new();

/// Returns what went wrong, or nothing. The app may start its screen more than once, but Stella starts only once.
pub fn start(folders: &[u8]) -> String {
    let phone = PHONE.get_or_init(|| Phone::new(serde_json::from_slice(folders).map_err(text)?).map(Arc::new));
    phone.as_ref().err().cloned().unwrap_or_default()
}

#[cfg(target_os = "android")]
mod android {
    use super::PHONE;
    use jni::EnvUnowned;
    use jni::errors::{Result, ThrowRuntimeExAndDefault};
    use jni::objects::{JByteArray, JObject};

    #[unsafe(no_mangle)]
    pub extern "system" fn Java_app_stella_core_Native_start<'a>(mut env: EnvUnowned<'a>, _this: JObject<'a>, folders: JByteArray<'a>) -> JByteArray<'a> {
        env.with_env(|env| -> Result<_> {
            let folders = env.convert_byte_array(&folders)?;
            env.byte_array_from_slice(super::start(&folders).as_bytes())
        })
        .resolve::<ThrowRuntimeExAndDefault>()
    }

    #[unsafe(no_mangle)]
    pub extern "system" fn Java_app_stella_core_Native_send<'a>(mut env: EnvUnowned<'a>, _this: JObject<'a>, letter: JByteArray<'a>) {
        env.with_env(|env| -> Result<_> {
            let letter = env.convert_byte_array(&letter)?;
            if let Some(Ok(phone)) = PHONE.get() {
                phone.send(&letter);
            }
            Ok(())
        })
        .resolve::<ThrowRuntimeExAndDefault>()
    }

    /// Waits, so it needs a thread of its own. Empty if Stella has not started.
    #[unsafe(no_mangle)]
    pub extern "system" fn Java_app_stella_core_Native_next<'a>(mut env: EnvUnowned<'a>, _this: JObject<'a>) -> JByteArray<'a> {
        env.with_env(|env| -> Result<_> {
            let letter = PHONE.get().and_then(|phone| phone.as_ref().ok()).and_then(|phone| phone.next()).unwrap_or_default();
            env.byte_array_from_slice(letter.as_bytes())
        })
        .resolve::<ThrowRuntimeExAndDefault>()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_are_answered() {
        let folder = std::env::temp_dir().join(format!("stella-mobile-{}", std::process::id()));
        let folders = Folders { engines: folder.join("none"), data: folder.join("data"), files: folder.join("files") };
        let phone = Arc::new(Phone::new(folders).unwrap());
        let ask = |command: Value| -> Value {
            phone.send(json!({"id": 7, "command": command}).to_string().as_bytes());
            let mut letter: Value = serde_json::from_str(&phone.next().unwrap()).unwrap();
            assert_eq!(letter["id"], 7);
            if letter.get("error").is_some() { json!({"error": letter["error"]}) } else { letter["result"].take() }
        };
        assert_eq!(ask(json!({"command": "start"})), Value::Null);
        assert_eq!(ask(json!({"command": "chats", "search": ""})), json!([]));
        assert!(ask(json!({"command": "dance"}))["error"].as_str().unwrap().contains("doesn't know"));

        std::fs::write(folder.join("picked"), "x").unwrap();
        assert_eq!(ask(json!({"command": "import_model", "path": format!("file://{}", folder.join("picked").display()), "name": "a.gguf"})), Value::Null);
        assert_eq!(ask(json!({"command": "models"})), json!([{"name": "a.gguf", "size": 1}]));
        // Without the engine it can't open, but it says so.
        assert!(ask(json!({"command": "open_model", "name": "a.gguf"}))["error"].is_string());
        for name in ["../stella.db", "x/a.gguf", "..\\a.gguf", "stella.db"] {
            assert!(ask(json!({"command": "delete_model", "name": name}))["error"].is_string(), "{name}");
        }
        assert_eq!(ask(json!({"command": "delete_model", "name": "a.gguf"})), Value::Null);

        assert!(ask(json!({"command": "fetch", "url": "https://example.com/"}))["error"].as_str().unwrap().contains("not allowed"));
        let program = json!({"kind": "program", "command": "sh", "args": []});
        assert!(ask(json!({"command": "add_server", "name": "x", "server": program}))["error"].is_string());
        // A runtime can't be dropped by one of its own tasks, and the last one may still be ending.
        std::mem::forget(phone);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
