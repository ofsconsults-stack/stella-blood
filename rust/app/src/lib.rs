//! Everything native that the desktop app and the phone app share: the model, chats, memories, files, the network and
//! MCP servers. The apps pass `Command`s from their screen to `App::call`. What needs the user's agreement is not a
//! `Command` but a method of its own, so that each app can ask first.

mod chat;
mod cloud;
mod engine;
mod link;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use chat::{Chat, lock};
use chat_format::Message;
pub use cloud::{Access, CloudModel, Question};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use stella_device::files::Folder;
use stella_device::mcp::{Connection, Keys, Server};
use stella_device::{download, lan, system, web};
use stella_store::{Fact, Store};
use stella_voice::Voice;

/// Gets the parts of a reply while it is written. Returns false if nobody listens any more.
pub type Show = Arc<dyn Fn(Value) -> bool + Send + Sync>;

/// The settings of this scope can only be changed by `add_server` and `remove_server`.
const SERVERS: &str = "mcp";
/// Models that stay where the user keeps them. The keys are paths, and only a file window adds them.
const OUTSIDE: &str = "models";
/// The name of the download of the files for voice.
const VOICE: &str = "voice";

pub struct Places {
    /// The folder with the Blood core and the engines.
    pub engines: PathBuf,
    /// Where chats, memories and settings are kept.
    pub data: PathBuf,
    /// The folder whose files Stella may read and change.
    pub files: PathBuf,
}

struct Inner {
    chat: Chat,
    store: Result<Mutex<Store>, String>,
    servers: Mutex<HashMap<String, Arc<Connection>>>,
    /// The downloads that run now, and what stops them.
    downloads: Mutex<HashMap<String, Arc<AtomicBool>>>,
    places: Places,
    voice: Voice,
    link: link::Link,
}

#[derive(Clone)]
pub struct App(Arc<Inner>);

#[derive(Deserialize)]
#[serde(tag = "command", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum Command {
    Begin { chat_id: Option<i64>, question: String },
    /// Writes one reply. If it calls tools, the screen runs them and asks again with their results.
    Generate { messages: Vec<Message>, tools: Vec<Value>, think_longer: bool },
    /// Saves the reply to a question from `Begin`.
    Finish { turn: i64, thought: String, answer: String, steps: Value, done: Value },
    Stop,
    Chats { search: String },
    Turns { id: i64 },
    RenameChat { id: i64, title: String },
    DeleteChat { id: i64 },
    Memories,
    /// Returns nothing if Stella knew this already.
    AddMemory { text: String },
    EditMemory { id: i64, text: String },
    Forget { id: i64 },
    Agents,
    SaveAgent { id: Option<i64>, data: Value },
    DeleteAgent { id: i64 },
    Setting { scope: String, key: String },
    SetSetting { scope: String, key: String, value: Option<Value> },
    Files,
    /// Bytes are written in Base64 here and in the next ones.
    ReadFile { path: String },
    /// The text of a PDF file.
    ReadPdf { path: String },
    /// The same for a file that the user attached.
    PdfText { bytes: String },
    WriteFile { path: String, bytes: String },
    DeleteFile { path: String },
    SystemInfo,
    LanTcp { host: String, port: u16, data: String },
    LanBroadcast { port: u16, data: String, ms: u64 },
    ReadPage { url: String },
    Servers,
    /// The models on this device.
    Models,
    /// Opens the model that was used last. Null if there is none.
    OpenLast,
    OpenModel { id: String },
    /// Frees its memory. The file stays.
    CloseModel,
    /// Deletes a file from Stella's own folder. A file outside of it is only taken off the list.
    DeleteModel { id: String },
    /// Goes on where an earlier download of the same file ended. False if it was stopped.
    Download { name: String, url: String, sha256: String },
    StopDownload { name: String },
    /// The languages that Stella understands when they are spoken.
    VoiceLanguages,
    /// Like `Download`, for a language. Its name for `StopDownload` is "voice".
    DownloadVoice { language: String },
    DeleteVoice,
    /// Holds a conversation until `StopListening`. The events are those of `stella_voice::Voice::listen`.
    Listen { language: String, interrupt: bool },
    StopListening,
    /// Stella starts or ends speaking, so that it doesn't listen to itself.
    Speaking { starts: bool },
    /// Says a sentence in English. An event comes when the next one may follow, and the result when it was heard.
    Say { text: String },
    Hush,
    /// The device link: who is linked and what they share.
    Link,
    /// Links devices until `LinkOff`. The events tell what other devices send.
    LinkOn { name: String },
    LinkOff,
    /// Shows a code for a new device, or takes it away.
    LinkCode { on: bool },
    /// Links with the device that shows this code.
    LinkJoin { code: String, address: Option<String> },
    LinkShare { id: String, share: u32 },
    Unlink { id: String },
    /// Visits all linked devices now.
    LinkSync,
    /// What this device can do for others.
    LinkAble { able: link::Able },
    LinkText { id: String, text: String },
    /// Sends a file of Stella's own folder.
    LinkFile { id: String, path: String },
    /// Gives a task to a device. See `App::link_task`.
    LinkTask { task: String, goal: String, role: Option<String>, device: Option<String>, held: Option<link::Held> },
    LinkFinish { held: link::Held, id: String, attempt: u32 },
    LinkResult { id: String, task: String, attempt: u32, ok: bool, text: String },
}

#[derive(Serialize)]
struct LocalModel {
    id: String,
    name: String,
    size: u64,
    /// In Stella's own folder.
    own: bool,
    /// The download was stopped before its end.
    partial: bool,
}

/// Model names come from the internet or from the user's files.
fn model_name(name: &str) -> Result<&str, String> {
    let good = name.len() <= 150 && name.ends_with(".gguf") && !name.starts_with('.') && !name.contains(['/', '\\', '\0', ':']);
    if good { Ok(name) } else { Err("A model is a file that ends in .gguf.".into()) }
}

fn to_json(value: impl Serialize) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|error| error.to_string())
}

fn bytes(text: &str) -> Result<Vec<u8>, String> {
    BASE64.decode(text).map_err(|_| "These bytes are damaged.".into())
}

impl Inner {
    fn store(&self) -> Result<MutexGuard<'_, Store>, String> {
        self.store.as_ref().map(lock).map_err(Clone::clone)
    }

    fn folder(&self) -> Result<Folder, String> {
        Folder::open(self.places.files.clone())
    }

    fn models_folder(&self) -> Result<PathBuf, String> {
        let folder = self.places.data.join("models");
        std::fs::create_dir_all(&folder).map_err(|error| format!("Stella could not create the folder for models: {error}"))?;
        Ok(folder)
    }

    fn models(&self) -> Result<Vec<LocalModel>, String> {
        let mut all = Vec::new();
        let busy: Vec<String> = lock(&self.downloads).keys().cloned().collect();
        for entry in std::fs::read_dir(self.models_folder()?).map_err(|error| error.to_string())?.flatten() {
            let file = entry.file_name().to_string_lossy().into_owned();
            let (name, partial) = match file.strip_suffix(".part") {
                Some(name) => (format!("{name}.gguf"), true),
                None => (file, false),
            };
            if model_name(&name).is_ok() && !(partial && busy.contains(&name)) {
                all.push(LocalModel { id: name.clone(), name, size: entry.metadata().map_or(0, |data| data.len()), own: true, partial });
            }
        }
        for (path, _) in self.store()?.settings(OUTSIDE)? {
            // A disk that is not connected now may come back, so the entry stays saved.
            if let Ok(data) = std::fs::metadata(&path) {
                let name = Path::new(&path).file_name().unwrap_or_default().to_string_lossy().into_owned();
                all.push(LocalModel { id: path, name, size: data.len(), own: false, partial: false });
            }
        }
        all.sort_by_key(|model| model.name.to_lowercase());
        Ok(all)
    }

    /// Where a model is, if the user has it.
    fn model_path(&self, id: &str) -> Result<PathBuf, String> {
        let known = self.models()?.into_iter().find(|model| model.id == id && !model.partial).ok_or("This model is not here any more.")?;
        Ok(if known.own { self.models_folder()?.join(known.name) } else { PathBuf::from(known.id) })
    }

    fn delete_model(&self, id: &str) -> Result<(), String> {
        if self.store()?.setting(OUTSIDE, id)?.is_some() {
            return self.store()?.set_setting(OUTSIDE, id, None);
        }
        let file = self.models_folder()?.join(model_name(id)?);
        if self.last_model().is_some_and(|last| last == file) {
            // Windows can't delete a file that is in use.
            self.chat.stop();
            self.chat.close();
        }
        let gone = |file: &Path| match std::fs::remove_file(file) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(format!("The model could not be deleted: {error}")),
            _ => Ok(()),
        };
        gone(&file.with_extension("part"))?;
        gone(&file)
    }

    fn last_model_file(&self) -> PathBuf {
        self.places.data.join("last-model.txt")
    }

    /// The model that was used last, if it is still there.
    fn last_model(&self) -> Option<PathBuf> {
        std::fs::read_to_string(self.last_model_file()).ok().map(PathBuf::from).filter(|path| path.exists())
    }

    /// Opens a model and remembers it for the next start.
    fn open_model(&self, path: &Path) -> Result<Value, String> {
        let mut view = self.chat.open(path)?;
        // From another folder, a relative path would lead nowhere.
        let path = std::path::absolute(path).unwrap_or(path.to_owned());
        if let Some(text) = path.to_str() {
            if path.parent() != Some(self.models_folder()?.as_path()) {
                view.id = text.to_string();
                self.store()?.set_setting(OUTSIDE, text, Some(&true.into()))?;
            }
            // Only a convenience, so a failure doesn't matter.
            let _ = std::fs::write(self.last_model_file(), text);
        }
        to_json(view)
    }

    /// Work that may take a moment, but never waits for the network.
    fn run(&self, command: Command, show: &Show) -> Result<Value, String> {
        use Command::*;
        match command {
            Begin { chat_id, question } => {
                let store = self.store()?;
                let mut learned = Vec::new();
                for fact in stella_store::learn(&question) {
                    learned.extend(store.remember(&fact)?);
                }
                let messages = stella_store::messages(&store, chat_id, &question)?;
                let chat = match chat_id {
                    Some(id) => id,
                    None => store.new_chat(&question)?.id,
                };
                Ok(json!({"chat": chat, "turn": store.ask(chat, &question)?, "learned": learned, "messages": messages}))
            }
            Generate { messages, tools, think_longer } => to_json(self.chat.reply(messages, &tools, think_longer, show)?),
            Finish { turn, thought, answer, steps, done } => to_json(self.store()?.answer(turn, thought.trim(), answer.trim(), &steps, &done)?),
            Stop => {
                self.chat.stop();
                Ok(Value::Null)
            }
            Chats { search } => to_json(self.store()?.chats(&search)?),
            Turns { id } => to_json(self.store()?.turns(id)?),
            RenameChat { id, title } => to_json(self.store()?.rename_chat(id, &title)?),
            DeleteChat { id } => to_json(self.store()?.delete_chat(id)?),
            Memories => to_json(self.store()?.memories()?),
            AddMemory { text } => to_json(self.store()?.remember(&Fact { topic: None, text })?),
            EditMemory { id, text } => to_json(self.store()?.edit_memory(id, &text)?),
            Forget { id } => to_json(self.store()?.forget(id)?),
            Agents => to_json(self.store()?.agents()?),
            SaveAgent { id, data } => to_json(self.store()?.save_agent(id, &data)?),
            DeleteAgent { id } => to_json(self.store()?.delete_agent(id)?),
            Setting { scope, .. } if scope == link::SCOPE => Err("The keys of the device link stay in here.".into()),
            Setting { scope, key } => to_json(self.store()?.setting(&scope, &key)?),
            SetSetting { scope, .. } if [SERVERS, OUTSIDE, link::SCOPE].contains(&scope.as_str()) => Err("Servers, models and devices have their own pages.".into()),
            SetSetting { scope, key, value } => to_json(self.store()?.set_setting(&scope, &key, value.as_ref())?),
            Files => to_json(self.folder()?.list()?),
            ReadFile { path } => Ok(BASE64.encode(self.folder()?.read(&path)?).into()),
            WriteFile { path, bytes: text } => to_json(self.folder()?.write(&path, &bytes(&text)?)?),
            DeleteFile { path } => to_json(self.folder()?.delete(&path)?),
            ReadPdf { path } => Ok(stella_device::pdf::text(&self.folder()?.read(&path)?)?.into()),
            PdfText { bytes: text } => Ok(stella_device::pdf::text(&bytes(&text)?)?.into()),
            SystemInfo => to_json(system::info()?),
            Servers => {
                let all = self.store()?.settings(SERVERS)?;
                let known = all.into_iter().filter(|(_, server)| serde_json::from_value::<Server>(server.clone()).is_ok());
                Ok(known.map(|(name, server)| json!({"name": name, "server": server})).collect())
            }
            Models => to_json(self.models()?),
            OpenLast => self.last_model().map_or(Ok(Value::Null), |path| self.open_model(&path)),
            OpenModel { id } => self.open_model(&self.model_path(&id)?),
            CloseModel => {
                self.chat.stop();
                self.chat.close();
                Ok(Value::Null)
            }
            DeleteModel { id } => to_json(self.delete_model(&id)?),
            StopDownload { name } => {
                if let Some(stop) = lock(&self.downloads).get(&name) {
                    stop.store(true, Ordering::SeqCst);
                }
                Ok(Value::Null)
            }
            VoiceLanguages => Ok(self.voice.languages().into()),
            DeleteVoice => to_json(self.voice.delete()?),
            Listen { language, interrupt } => {
                let turns = engine::turns(&self.places.engines)?;
                to_json(self.voice.listen(&language, interrupt, turns, |event| show(event))?)
            }
            StopListening => to_json(self.voice.end()),
            Speaking { starts } => to_json(self.voice.speaking(starts)),
            Say { text } => to_json(self.voice.say(&text, || drop(show(json!({"kind": "ready"}))))?),
            Hush => to_json(self.voice.hush()),
            _ => unreachable!("`call` does the others"),
        }
    }
}

impl App {
    /// A problem with the data is told by every command that needs it, so that the screen can explain it.
    pub fn new(places: Places) -> App {
        let store = std::fs::create_dir_all(&places.data)
            .map_err(|error| format!("Stella could not create the folder for your chats: {error}"))
            .and_then(|()| Store::open(&places.data.join("stella.db")))
            .map(Mutex::new);
        if store.is_ok() {
            // It may take a moment, and nothing depends on it.
            let file = places.data.join("stella.db");
            std::thread::spawn(move || Store::copy(&file));
        }
        let voice = Voice::new(places.data.join("voice"));
        App(Arc::new(Inner { chat: Chat::new(places.engines.clone()), store, servers: Mutex::default(), downloads: Mutex::default(), places, voice, link: link::Link::default() }))
    }

    /// Sound from the microphone of a phone, while a `Listen` runs. 16,000 samples per second.
    pub fn hear(&self, sound: Vec<f32>) {
        self.0.voice.hear(sound);
    }

    /// Registers a download, so that it can be stopped and does not start twice.
    fn begin_download(&self, name: &str) -> Result<Arc<AtomicBool>, String> {
        let stop = Arc::new(AtomicBool::new(false));
        match lock(&self.0.downloads).entry(name.to_string()) {
            Entry::Occupied(_) => Err("This is already being downloaded.".into()),
            Entry::Vacant(place) => Ok(place.insert(stop).clone()),
        }
    }

    async fn download_voice(&self, language: &str, show: &Show, stop: &AtomicBool) -> Result<bool, String> {
        let missing = self.0.voice.missing(language)?;
        let total: u64 = missing.iter().map(|(part, _)| part.size).sum();
        let mut before = 0;
        for (part, file) in missing {
            let progress = |done: u64, _: u64| show(json!({"done": before + done, "total": total})) && !stop.load(Ordering::SeqCst);
            // A file that was not unpacked yet is there already.
            if !file.exists() && !download::file(part.url, part.sha256, &file, progress).await? {
                return Ok(false);
            }
            self.blocking(move |inner| inner.voice.unpack(part, &file)).await?;
            before += part.size;
        }
        Ok(true)
    }

    async fn blocking<T: Send + 'static>(&self, work: impl FnOnce(&Inner) -> Result<T, String> + Send + 'static) -> Result<T, String> {
        let inner = self.0.clone();
        tokio::task::spawn_blocking(move || work(&inner)).await.map_err(|error| error.to_string())?
    }

    pub async fn call(&self, command: Command, show: Show) -> Result<Value, String> {
        match command {
            Command::LanTcp { host, port, data } => Ok(BASE64.encode(lan::tcp(&host, port, &bytes(&data)?).await?).into()),
            Command::LanBroadcast { port, data, ms } => {
                let replies = lan::broadcast(port, &bytes(&data)?, ms).await?;
                Ok(replies.into_iter().map(|reply| json!({"host": reply.host, "data": BASE64.encode(reply.data)})).collect())
            }
            Command::ReadPage { url } => to_json(web::read(&url).await?),
            Command::Download { name, url, sha256 } => {
                let file = self.0.models_folder()?.join(model_name(&name)?);
                // The screen only offers models from here. Their servers may send us on to another one.
                if !url.starts_with("https://huggingface.co/") {
                    return Err("Models come from huggingface.co.".into());
                }
                let stop = self.begin_download(&name)?;
                let progress = move |done: u64, total: u64| show(json!({"done": done, "total": total})) && !stop.load(Ordering::SeqCst);
                let whole = download::file(&url, &sha256, &file, progress).await;
                lock(&self.0.downloads).remove(&name);
                whole.map(Value::Bool)
            }
            Command::DownloadVoice { language } => {
                let stop = self.begin_download(VOICE)?;
                let whole = self.download_voice(&language, &show, &stop).await;
                lock(&self.0.downloads).remove(VOICE);
                whole.map(Value::Bool)
            }
            Command::Link => self.link_state(),
            Command::LinkOn { name } => to_json(self.link_on(&name, stella_link::PORT, show).await?),
            Command::LinkOff => to_json(self.link_off()),
            Command::LinkCode { on } => self.link_code(on),
            Command::LinkJoin { code, address } => self.link_join(&code, address.as_deref()).await,
            Command::LinkShare { id, share } => to_json(self.link_share(&id, share)?),
            Command::Unlink { id } => to_json(self.unlink(&id).await?),
            Command::LinkSync => to_json(self.link_round(true).await),
            Command::LinkAble { able } => to_json(self.link_able(able)),
            Command::LinkText { id, text } => to_json(self.link_text(&id, text).await?),
            Command::LinkFile { id, path } => to_json(self.link_file(&id, path).await?),
            Command::LinkTask { task, goal, role, device, held } => self.link_task(task, goal, role, device, held.unwrap_or_default()).await,
            Command::LinkFinish { held, id, attempt } => to_json(self.link_finish(held, &id, attempt)?),
            Command::LinkResult { id, task, attempt, ok, text } => to_json(self.link_result(&id, task, attempt, ok, text).await?),
            command => self.blocking(move |inner| inner.run(command, &show)).await,
        }
    }

    /// For a file that the user picked in a window of the system, or named when they started Stella.
    pub async fn open_file(&self, path: PathBuf) -> Result<Value, String> {
        self.blocking(move |inner| inner.open_model(&path)).await
    }

    /// Takes a file that the user picked into Stella's own folder. Phones only lend files to an app.
    pub async fn import_model(&self, from: PathBuf, name: String) -> Result<(), String> {
        self.blocking(move |inner| {
            let file = inner.models_folder()?.join(model_name(&name)?);
            let part = file.with_extension("part");
            // Between two storages, a file can only be copied.
            let moved = std::fs::rename(&from, &file).or_else(|_| {
                std::fs::copy(&from, &part).and_then(|_| std::fs::rename(&part, &file)).and_then(|()| std::fs::remove_file(&from))
            });
            moved.map_err(|error| format!("The model could not be copied: {error}"))
        })
        .await
    }

    /// The models that a key can use, which also shows that it works.
    pub async fn cloud_models(&self, provider: &str, access: &Access) -> Result<Vec<CloudModel>, String> {
        cloud::models(provider, access).await
    }

    /// Like `Command::Generate`, but on the server of a provider. `Command::Stop` ends it too.
    pub async fn cloud_generate(&self, question: Question, access: &Access, show: Show) -> Result<Value, String> {
        let stop = &self.0.chat.stop;
        stop.store(false, Ordering::SeqCst);
        to_json(cloud::generate(question, access, &show, stop).await?)
    }

    /// Opens a model and answers one question, without saving anything.
    pub fn check(&self, model: &Path) -> Result<String, String> {
        let view = self.0.chat.open(model)?;
        let messages = stella_store::messages(&Store::in_memory()?, None, "What is the capital of France?")?;
        let show: Show = Arc::new(|_| true);
        let reply = self.0.chat.reply(messages, &[], false, &show)?;
        Ok(format!("{} answered: {}", view.name, reply.answer.trim()))
    }

    /// The caller must have asked the user, and shown them `Server::describe`.
    pub async fn add_server(&self, name: String, server: &Server) -> Result<(), String> {
        server_name(&name)?;
        server.describe()?;
        let value = to_json(server)?;
        self.blocking(move |inner| {
            lock(&inner.servers).remove(&name);
            inner.store()?.set_setting(SERVERS, &name, Some(&value))
        })
        .await
    }

    pub async fn remove_server(&self, name: String) -> Result<(), String> {
        self.blocking(move |inner| {
            lock(&inner.servers).remove(&name);
            inner.store()?.set_setting(SERVERS, &name, None)
        })
        .await
    }

    /// Carries one message to a server that the user has added. The first message starts it, and only then its keys are read.
    pub async fn ask_server(&self, name: String, message: &Value, keys: impl FnOnce() -> Keys + Send + 'static) -> Result<Value, String> {
        let open = lock(&self.0.servers).get(&name).cloned();
        let link = if message["method"] == "initialize" {
            let wanted = name.clone();
            let saved = self.blocking(move |inner| inner.store()?.setting(SERVERS, &wanted)).await?.ok_or("There is no such server.")?;
            let server: Server = serde_json::from_value(saved).map_err(|error| error.to_string())?;
            let keys = self.blocking(move |_| Ok(keys())).await?;
            let link = Arc::new(Connection::open(&server, keys).await?);
            lock(&self.0.servers).insert(name.clone(), link.clone());
            link
        } else {
            open.ok_or("The server has stopped.")?
        };
        let answer = link.send(message).await;
        if answer.is_err() {
            // The next use starts it again.
            lock(&self.0.servers).remove(&name);
        }
        answer
    }
}

pub fn server_name(name: &str) -> Result<(), String> {
    if name.trim().is_empty() || name.trim() != name || name.len() > 60 || name.contains(char::is_control) {
        return Err("Give the server a short name.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn call(app: &App, command: Value) -> Result<Value, String> {
        app.call(serde_json::from_value(command).map_err(|error| error.to_string())?, Arc::new(|_| true)).await
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn commands_reach_every_part() {
        let folder = std::env::temp_dir().join(format!("stella-app-{}", std::process::id()));
        let places = || Places { engines: folder.join("none"), data: folder.join("data"), files: folder.join("files") };
        let app = App::new(places());

        call(&app, json!({"command": "write_file", "path": "a/b.txt", "bytes": "aGk="})).await.unwrap();
        assert_eq!(call(&app, json!({"command": "read_file", "path": "a/b.txt"})).await.unwrap(), "aGk=");
        assert_eq!(call(&app, json!({"command": "files"})).await.unwrap()[0]["path"], "a/b.txt");
        assert!(call(&app, json!({"command": "read_file", "path": "../data/stella.db"})).await.is_err());

        call(&app, json!({"command": "set_setting", "scope": "s", "key": "k", "value": [1]})).await.unwrap();
        assert_eq!(call(&app, json!({"command": "setting", "scope": "s", "key": "k"})).await.unwrap(), json!([1]));
        call(&app, json!({"command": "set_setting", "scope": "s", "key": "k", "value": null})).await.unwrap();
        assert_eq!(call(&app, json!({"command": "setting", "scope": "s", "key": "k"})).await.unwrap(), Value::Null);

        let id = call(&app, json!({"command": "save_agent", "id": null, "data": {"goal": "g"}})).await.unwrap();
        assert_eq!(call(&app, json!({"command": "agents"})).await.unwrap(), json!([{"id": id, "data": {"goal": "g"}}]));
        assert_eq!(call(&app, json!({"command": "generate", "messages": [], "tools": [], "thinkLonger": false})).await.unwrap_err(), "Open a model first.");
        assert!(call(&app, json!({"command": "lan_tcp", "host": "8.8.8.8", "port": 80, "data": ""})).await.is_err());
        assert!(call(&app, json!({"command": "read_page", "url": "http://127.0.0.1"})).await.is_err());
        assert!(call(&app, json!({"command": "format_disk"})).await.is_err());

        // Servers can't come in through settings.
        let server = json!({"kind": "program", "command": "stella-no-such-program", "args": []});
        assert!(call(&app, json!({"command": "set_setting", "scope": "mcp", "key": "x", "value": server})).await.is_err());
        app.add_server("x".into(), &serde_json::from_value(server.clone()).unwrap()).await.unwrap();
        assert_eq!(call(&app, json!({"command": "servers"})).await.unwrap(), json!([{"name": "x", "server": server}]));
        let start = json!({"id": 1, "method": "initialize"});
        assert!(app.ask_server("x".into(), &start, Keys::new).await.unwrap_err().contains("not installed"));
        assert_eq!(app.ask_server("x".into(), &json!({"id": 2, "method": "tools/list"}), Keys::new).await.unwrap_err(), "The server has stopped.");
        app.remove_server("x".into()).await.unwrap();
        assert_eq!(call(&app, json!({"command": "servers"})).await.unwrap(), json!([]));

        assert_eq!(call(&app, json!({"command": "open_last"})).await.unwrap(), Value::Null);
        let own = folder.join("data/models");
        std::fs::create_dir_all(&own).unwrap();
        for file in ["b.gguf", "c.part", "notes.txt"] {
            std::fs::write(own.join(file), "x").unwrap();
        }
        std::fs::write(folder.join("picked"), "x").unwrap();
        app.import_model(folder.join("picked"), "a.gguf".into()).await.unwrap();
        let models = call(&app, json!({"command": "models"})).await.unwrap();
        let short: Vec<_> = models.as_array().unwrap().iter().map(|m| (m["name"].as_str().unwrap(), m["partial"].as_bool().unwrap())).collect();
        assert_eq!(short, [("a.gguf", false), ("b.gguf", false), ("c.gguf", true)]);
        for id in ["c.gguf", "../stella.db", "x/a.gguf", "..\\a.gguf", "nothing.gguf"] {
            assert!(call(&app, json!({"command": "open_model", "id": id})).await.is_err(), "{id}");
        }
        // Without the engine it can't open, but it says so.
        assert!(!call(&app, json!({"command": "open_model", "id": "a.gguf"})).await.unwrap_err().contains("not here"));
        for id in ["a.gguf", "c.gguf"] {
            call(&app, json!({"command": "delete_model", "id": id})).await.unwrap();
        }
        assert!(call(&app, json!({"command": "delete_model", "id": "../stella.db"})).await.is_err());
        assert_eq!(call(&app, json!({"command": "models"})).await.unwrap().as_array().unwrap().len(), 1);
        assert!(call(&app, json!({"command": "set_setting", "scope": "models", "key": "C:/secret.gguf", "value": true})).await.is_err());
        for (name, url) in [("a.gguf", "https://bad.example/a.gguf"), ("../a.gguf", "https://huggingface.co/a.gguf")] {
            assert!(call(&app, json!({"command": "download", "name": name, "url": url, "sha256": ""})).await.is_err());
        }
        assert!(app.open_file(folder.join("no.gguf")).await.is_err());
        drop(app);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
