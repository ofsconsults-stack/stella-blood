//! Stella's native part for phones. The app sends messages as JSON and waits for messages back:
//!
//! `{"id": 1, "command": {"command": "chats", "search": ""}}` leads to any number of `{"id": 1, "event": …}`, and then to one
//! `{"id": 1, "result": …}` or `{"id": 1, "error": "…"}`.
//!
//! `modules/stella-core` in the app has the other side.

use serde::Deserialize;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use stella_app::{Access, App, Command, Places, Question, Show};
use stella_device::mcp::{Keys, Server};
use stella_device::fetch;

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
    /// Takes a file that the user picked into Stella's own folder.
    ImportModel { path: String, name: String },
    Fetch(fetch::Request),
    /// The app has asked the user.
    AddServer { name: String, server: Server },
    RemoveServer { name: String },
    /// The app keeps the keys of providers too.
    CloudModels { provider: String, access: Access },
    CloudGenerate { #[serde(flatten)] question: Question, access: Access },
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
    hosts: Vec<String>,
    runtime: tokio::runtime::Runtime,
    sender: Sender<String>,
    receiver: Mutex<Receiver<String>>,
}

fn text(error: impl ToString) -> String {
    error.to_string()
}

impl Phone {
    pub fn new(folders: Folders) -> Result<Phone, String> {
        let (sender, receiver) = channel();
        Ok(Phone {
            app: App::new(Places { engines: folders.engines, data: folders.data, files: folders.files }),
            hosts: serde_json::from_str(HOSTS).map_err(text)?,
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

    /// Sound from the microphone, with 16,000 samples of 16 bits per second.
    pub fn hear(&self, sound: &[i16]) {
        self.app.hear(sound.iter().map(|sample| f32::from(*sample) / 32768.0).collect());
    }

    async fn run(&self, command: PhoneCommand, show: Show) -> Result<Value, String> {
        match command {
            PhoneCommand::ImportModel { path, name } => {
                let from = PathBuf::from(path.strip_prefix("file://").unwrap_or(&path));
                self.app.import_model(from, name).await.map(|()| Value::Null)
            }
            PhoneCommand::CloudModels { provider, access } => serde_json::to_value(self.app.cloud_models(&provider, &access).await?).map_err(text),
            PhoneCommand::CloudGenerate { question, access } => self.app.cloud_generate(question, &access, show).await,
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
    use jni::objects::{JByteArray, JObject, JShortArray};
    use jni::sys::jint;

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

    #[unsafe(no_mangle)]
    pub extern "system" fn Java_app_stella_core_Native_hear<'a>(mut env: EnvUnowned<'a>, _this: JObject<'a>, sound: JShortArray<'a>, length: jint) {
        env.with_env(|env| -> Result<_> {
            let mut samples = vec![0i16; usize::try_from(length).unwrap_or(0)];
            sound.get_region(env, 0, &mut samples)?;
            if let Some(Ok(phone)) = PHONE.get() {
                phone.hear(&samples);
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
        assert_eq!(ask(json!({"command": "chats", "search": ""})), json!([]));
        assert!(ask(json!({"command": "dance"}))["error"].as_str().unwrap().contains("doesn't know"));

        std::fs::write(folder.join("picked"), "x").unwrap();
        assert_eq!(ask(json!({"command": "import_model", "path": format!("file://{}", folder.join("picked").display()), "name": "a.gguf"})), Value::Null);
        assert_eq!(ask(json!({"command": "models"})), json!([{"id": "a.gguf", "name": "a.gguf", "size": 1, "own": true, "partial": false}]));
        assert!(ask(json!({"command": "cloud_models", "provider": "openai", "access": {}}))["error"].as_str().unwrap().contains("key"));

        assert!(ask(json!({"command": "fetch", "url": "https://example.com/"}))["error"].as_str().unwrap().contains("not allowed"));
        let program = json!({"kind": "program", "command": "sh", "args": []});
        assert!(ask(json!({"command": "add_server", "name": "x", "server": program}))["error"].is_string());
        // A runtime can't be dropped by one of its own tasks, and the last one may still be ending.
        std::mem::forget(phone);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
