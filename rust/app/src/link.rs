//! The link between the user's own devices: who is linked, what they share, and tasks that one does for another. The
//! rules for sharing and for tasks are those of `core/link.blood`.

use crate::engine::{self, Claim, Device, LinkRules, Task};
use crate::{App, Show, lock};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use stella_device::lan::is_near;
use stella_link::{Caller, Keys, Line, PORT, Search};
use stella_store::{Changes, Kind};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::Notify;
use tokio::time::timeout;

type Result<T> = std::result::Result<T, String>;

/// The settings of this scope hold the key of this device, so no command can read them.
pub const SCOPE: &str = "link";
const DEVICE: &str = "device.";

const MEMORY: u32 = 1;
const CHATS: u32 = 2;
const FILES: u32 = 4;
const TASKS: u32 = 8;
const EVERYTHING: u32 = MEMORY | CHATS | FILES | TASKS;

const CODE_LASTS: Duration = Duration::from_secs(120);
const MOST_TRIES: u32 = 5;
const LARGEST_FILE: usize = 25_000_000;
const SYNC_EVERY: Duration = Duration::from_secs(30);
const ONLINE_FOR: Duration = Duration::from_secs(75);
/// An agent needs time. After this, another device may take over.
const TASK_MS: u64 = 60 * 60_000;
const PLUGGED_IN: u32 = 1;
const UNMETERED: u32 = 2;
const HAS_MODEL: u64 = 1;

/// A device that is linked with this one.
#[derive(Serialize, Deserialize, Clone)]
struct Linked {
    name: String,
    public: String,
    /// What this device shares, and what the other one does.
    share: u32,
    theirs: u32,
    /// How far this device has read the other's changes, and the other this one's.
    got: i64,
    sent: i64,
    address: Option<SocketAddr>,
}

/// What a device can do now.
#[derive(Serialize, Deserialize, Clone, Copy, Default)]
#[serde(rename_all = "camelCase")]
pub struct Able {
    /// A model is chosen.
    ready: bool,
    /// Agents that work or wait.
    running: u32,
    battery: u32,
    charging: bool,
    #[serde(default)]
    free: u64,
}

struct Seen {
    last: Instant,
    able: Able,
}

struct Code {
    text: String,
    until: Instant,
    tries: u32,
}

#[derive(Default)]
struct State {
    /// Where this device takes calls. None while the link is off.
    port: Option<u16>,
    name: String,
    code: Option<Code>,
    able: Able,
    seen: HashMap<String, Seen>,
    tried: HashMap<String, Instant>,
    searched: HashMap<String, Instant>,
    show: Option<Show>,
}

#[derive(Default)]
pub struct Link {
    state: Mutex<State>,
    off: Notify,
}

#[derive(Serialize, Deserialize)]
struct Hello {
    name: String,
    port: u16,
    share: u32,
    able: Able,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "lowercase")]
enum Request {
    Hello(Hello),
    /// The other device wants what changed here.
    Pull { after: i64 },
    /// The other device brings what changed there.
    Push { changes: Changes },
    Task { task: String, attempt: u32, goal: String, role: Option<String> },
    Result { task: String, attempt: u32, ok: bool, text: String },
    Text { text: String },
    File { name: String, bytes: String },
    Unlink,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64)
}

fn share_of(kind: Kind) -> u32 {
    if kind == Kind::Memory { MEMORY } else { CHATS }
}

/// The name that a device gives itself, in a form that fits on the screen.
fn clean(name: &str) -> String {
    let name: String = name.chars().filter(|c| !c.is_control()).take(40).collect();
    if name.trim().is_empty() { "Unnamed device".into() } else { name.trim().into() }
}

/// A name for a file that came from another device, without a path.
fn file_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let good: String = last.chars().map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c }).take(120).collect();
    let good = good.trim_matches(['.', ' ']).to_string();
    if good.is_empty() { "file".into() } else { good }
}

async fn ask(line: &mut Line, request: &Request) -> Result<Value> {
    line.send(&serde_json::to_vec(request).map_err(|error| error.to_string())?).await?;
    let mut answer: Value = serde_json::from_slice(&line.receive().await?).map_err(|_| "The other device has another version of Stella. Update both.")?;
    match answer["error"].as_str() {
        Some(error) => Err(error.to_string()),
        None => Ok(answer.get_mut("ok").map(Value::take).unwrap_or_default()),
    }
}

impl App {
    fn link(&self) -> &Link {
        &self.0.link
    }

    fn link_rules(&self) -> Result<LinkRules> {
        engine::link_rules(&self.0.places.engines)
    }

    /// The keys are made when they are needed for the first time.
    fn link_keys(&self) -> Result<Keys> {
        let store = self.0.store()?;
        let bytes = |value: &Value| value.as_str().and_then(|text| BASE64.decode(text).ok());
        if let Some(saved) = store.setting(SCOPE, "keys")?
            && let (Some(private), Some(public)) = (bytes(&saved["private"]), bytes(&saved["public"]))
        {
            return Ok(Keys { private, public });
        }
        let keys = stella_link::new_keys()?;
        let saved = json!({"private": BASE64.encode(&keys.private), "public": BASE64.encode(&keys.public)});
        store.set_setting(SCOPE, "keys", Some(&saved))?;
        Ok(keys)
    }

    fn linked(&self) -> Result<Vec<(String, Linked)>> {
        let all = self.0.store()?.settings(SCOPE)?.into_iter();
        Ok(all.filter_map(|(key, value)| Some((key.strip_prefix(DEVICE)?.to_string(), serde_json::from_value(value).ok()?))).collect())
    }

    fn linked_one(&self, id: &str) -> Result<Linked> {
        let saved = self.0.store()?.setting(SCOPE, &format!("{DEVICE}{id}"))?;
        saved.and_then(|value| serde_json::from_value(value).ok()).ok_or("This device is not linked any more.".into())
    }

    fn change_linked(&self, id: &str, change: impl FnOnce(&mut Linked)) -> Result<Linked> {
        let store = self.0.store()?;
        let key = format!("{DEVICE}{id}");
        let saved = store.setting(SCOPE, &key)?.and_then(|value| serde_json::from_value(value).ok());
        let mut linked: Linked = saved.ok_or("This device is not linked any more.")?;
        change(&mut linked);
        store.set_setting(SCOPE, &key, Some(&serde_json::to_value(&linked).map_err(|error| error.to_string())?))?;
        Ok(linked)
    }

    fn forget_linked(&self, id: &str) -> Result<()> {
        self.0.store()?.set_setting(SCOPE, &format!("{DEVICE}{id}"), None)?;
        lock(&self.link().state).seen.remove(id);
        self.tell_link(json!({"kind": "changed"}));
        Ok(())
    }

    fn add_linked(&self, line: &Line, hello: &Hello, address: IpAddr) -> Result<()> {
        let id = stella_link::id(&line.them);
        let linked = Linked {
            name: clean(&hello.name),
            public: BASE64.encode(&line.them),
            share: EVERYTHING,
            theirs: hello.share,
            got: 0,
            sent: 0,
            address: Some(SocketAddr::new(address, hello.port)),
        };
        let value = serde_json::to_value(&linked).map_err(|error| error.to_string())?;
        self.0.store()?.set_setting(SCOPE, &format!("{DEVICE}{id}"), Some(&value))?;
        lock(&self.link().state).seen.insert(id.clone(), Seen { last: Instant::now(), able: hello.able });
        self.tell_link(json!({"kind": "linked", "id": id, "name": linked.name}));
        Ok(())
    }

    fn tell_link(&self, event: Value) {
        let show = lock(&self.link().state).show.clone();
        if let Some(show) = show {
            show(event);
        }
    }

    fn hello(&self, share: u32) -> Hello {
        let state = lock(&self.link().state);
        let mut able = state.able;
        able.free = sysinfo::System::new().map_or(0, |mut system| {
            system.refresh_memory();
            system.available_memory()
        });
        Hello { name: state.name.clone(), port: state.port.unwrap_or(PORT), share, able }
    }

    /// What the screen shows.
    pub fn link_state(&self) -> Result<Value> {
        let linked = self.linked()?;
        let state = lock(&self.link().state);
        let code = state.code.as_ref().filter(|code| code.until > Instant::now());
        let devices: Vec<Value> = linked
            .into_iter()
            .map(|(id, linked)| {
                let online = state.port.is_some() && state.seen.get(&id).is_some_and(|seen| seen.last.elapsed() < ONLINE_FOR);
                json!({"id": id, "name": linked.name, "share": linked.share, "theirs": linked.theirs, "online": online})
            })
            .collect();
        Ok(json!({
            "on": state.port.is_some(), "name": if state.name.is_empty() { clean(&sysinfo::System::host_name().unwrap_or_default()) } else { state.name.clone() }, "devices": devices, "code": code.map(|code| &code.text),
            "address": stella_link::own_address().map(|ip| match state.port { Some(port) if port != PORT => format!("{ip}:{port}"), _ => ip.to_string() }),
        }))
    }

    pub fn link_able(&self, able: Able) {
        lock(&self.link().state).able = able;
    }

    /// Links devices until `link_off`. The events tell what other devices send.
    pub async fn link_on(&self, name: &str, port: u16, show: Show) -> Result<()> {
        let keys = self.link_keys()?;
        // Without the rules nothing may be shared.
        self.link_rules()?;
        // The screen may have been started again.
        for _ in 0..100 {
            if lock(&self.link().state).port.is_none() {
                break;
            }
            self.link_off();
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let taken = |error: std::io::Error| match error.kind() {
            std::io::ErrorKind::AddrInUse => "Another program uses the port of the device link. Is Stella open twice?".to_string(),
            _ => format!("The device link could not start: {error}"),
        };
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)).await.map_err(taken)?;
        let port = listener.local_addr().map_err(taken)?.port();
        let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, port)).await.map_err(taken)?;
        let off = self.link().off.notified();
        tokio::pin!(off);
        {
            let mut state = lock(&self.link().state);
            (state.port, state.name, state.show) = (Some(port), clean(name), Some(show));
        }
        self.tell_link(json!({"kind": "changed"}));
        let mut tick = tokio::time::interval(Duration::from_secs(3));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut question = [0; 64];
        let mut round: Option<tokio::task::JoinHandle<()>> = None;
        loop {
            tokio::select! {
                () = &mut off => break,
                call = listener.accept() => if let Ok((stream, from)) = call && is_near(from.ip()) {
                    let app = self.clone();
                    // A caller who fails has only wasted their own time.
                    tokio::spawn(async move { app.answer_link(stream, from.ip()).await });
                },
                asked = socket.recv_from(&mut question) => if let Ok((length, from)) = asked && is_near(from.ip()) {
                    let code = self.shown_code().is_some();
                    if let Some(answer) = stella_link::answer_search(&question[..length], &keys.public, port, code) {
                        let _ = socket.send_to(&answer, from).await;
                    }
                },
                _ = tick.tick() => if round.as_ref().is_none_or(tokio::task::JoinHandle::is_finished) {
                    let app = self.clone();
                    round = Some(tokio::spawn(async move { app.link_round(false).await }));
                },
            }
        }
        if let Some(round) = round {
            round.abort();
        }
        let mut state = lock(&self.link().state);
        (state.port, state.code, state.show) = (None, None, None);
        state.seen.clear();
        Ok(())
    }

    pub fn link_off(&self) {
        self.link().off.notify_waiters();
    }

    fn shown_code(&self) -> Option<String> {
        let state = lock(&self.link().state);
        state.code.as_ref().filter(|code| code.until > Instant::now()).map(|code| code.text.clone())
    }

    /// Shows a new code for a device to be linked, for two minutes. Without `on`, it takes the code away.
    pub fn link_code(&self, on: bool) -> Result<Value> {
        let mut state = lock(&self.link().state);
        if state.port.is_none() {
            return Err("Turn on the device link first.".into());
        }
        state.code = if on { Some(Code { text: stella_link::new_code()?, until: Instant::now() + CODE_LASTS, tries: 0 }) } else { None };
        Ok(state.code.as_ref().map(|code| json!({"code": code.text, "seconds": CODE_LASTS.as_secs()})).unwrap_or_default())
    }

    /// Links with the device that shows `code`. It is searched for, unless its address is given.
    pub async fn link_join(&self, code: &str, address: Option<&str>) -> Result<Value> {
        let keys = self.link_keys()?;
        if lock(&self.link().state).port.is_none() {
            return Err("Turn on the device link first.".into());
        }
        let places = match address.map(str::trim).filter(|address| !address.is_empty()) {
            Some(address) => {
                let place = address.parse().or_else(|_| address.parse().map(|ip: IpAddr| SocketAddr::new(ip, PORT)));
                vec![place.map_err(|_| "An address looks like 192.168.1.20.")?]
            }
            None => stella_link::search(Search::WithCode, (Ipv4Addr::BROADCAST, PORT).into(), Duration::from_secs(3)).await?,
        };
        if places.is_empty() {
            return Err("No device with a code was found. Are both in the same network? You can also enter the address that the other device shows.".into());
        }
        let mut problem = String::new();
        for place in places.into_iter().filter(|place| is_near(place.ip())) {
            let work = async {
                let mut line = stella_link::meet(connect(place).await?, &keys, code).await?;
                let answer = ask(&mut line, &Request::Hello(self.hello(EVERYTHING))).await;
                let hello: Hello = serde_json::from_value(answer.map_err(|_| "The code is wrong or too old.")?).map_err(|error| error.to_string())?;
                self.add_linked(&line, &hello, place.ip())?;
                Ok::<_, String>(json!({"id": stella_link::id(&line.them), "name": clean(&hello.name)}))
            };
            match work.await {
                Ok(linked) => return Ok(linked),
                Err(error) => problem = error,
            }
        }
        Err(if problem.is_empty() { "This address is not in your network.".into() } else { problem })
    }

    pub fn link_share(&self, id: &str, share: u32) -> Result<()> {
        // Everything is looked through again, because it was skipped before.
        self.change_linked(id, |linked| (linked.share, linked.got, linked.sent) = (share & EVERYTHING, 0, 0))?;
        lock(&self.link().state).tried.remove(id);
        Ok(())
    }

    /// Takes effect here at once. The other device hears of it if it can be reached.
    pub async fn unlink(&self, id: &str) -> Result<()> {
        let told = self.link_line(id).await;
        self.forget_linked(id)?;
        if let Ok(mut line) = told {
            let _ = ask(&mut line, &Request::Unlink).await;
        }
        Ok(())
    }

    /// Opens a connection to a linked device, wherever it is in the network now.
    async fn link_line(&self, id: &str) -> Result<Line> {
        let keys = self.link_keys()?;
        let linked = self.linked_one(id)?;
        let public = BASE64.decode(&linked.public).map_err(|error| error.to_string())?;
        if lock(&self.link().state).port.is_none() {
            return Err("Turn on the device link first.".into());
        }
        if let Some(address) = linked.address
            && let Ok(stream) = connect(address).await
            && let Ok(line) = stella_link::call(stream, &keys, &public).await
        {
            return Ok(line);
        }
        let gone = || format!("{} can't be reached now.", linked.name);
        {
            let searched = &mut lock(&self.link().state).searched;
            if searched.get(id).is_some_and(|last| last.elapsed() < Duration::from_secs(20)) {
                return Err(gone());
            }
            searched.insert(id.to_string(), Instant::now());
        }
        let found = stella_link::search(Search::Known(&public), (Ipv4Addr::BROADCAST, PORT).into(), Duration::from_millis(1500)).await?;
        let place = found.into_iter().find(|place| is_near(place.ip())).ok_or_else(gone)?;
        let line = stella_link::call(connect(place).await?, &keys, &public).await?;
        self.change_linked(id, |linked| linked.address = Some(place))?;
        Ok(line)
    }

    /// Notes what the other device said about itself. Returns what both share.
    fn greeted(&self, id: &str, hello: &Hello, address: IpAddr) -> Result<(u32, u32)> {
        let before = self.linked_one(id)?;
        let name = clean(&hello.name);
        let place = Some(SocketAddr::new(address, hello.port));
        let news = before.name != name || before.theirs != hello.share;
        if news || before.address != place {
            self.change_linked(id, |linked| {
                (linked.name, linked.address) = (name, place);
                if linked.theirs != hello.share {
                    (linked.theirs, linked.got, linked.sent) = (hello.share, 0, 0);
                }
            })?;
        }
        let seen = Seen { last: Instant::now(), able: hello.able };
        let old = lock(&self.link().state).seen.insert(id.to_string(), seen);
        if news || old.is_none_or(|old| old.last.elapsed() > ONLINE_FOR) {
            self.tell_link(json!({"kind": "changed"}));
        }
        Ok((before.share, hello.share))
    }

    fn sharing(&self, mine: u32, theirs: u32) -> Result<impl Fn(u32) -> bool + Copy> {
        let rules = self.link_rules()?;
        Ok(move |kind| rules.may_share(kind, mine, theirs))
    }

    fn take_changes(&self, id: &str, changes: &Changes, (mine, theirs): (u32, u32)) -> Result<()> {
        let may = self.sharing(mine, theirs)?;
        let news = self.0.store()?.apply(&changes.records, |kind| may(share_of(kind)))?;
        // If the switches were changed in the meantime, everything is read again.
        self.change_linked(id, |linked| if (linked.share, linked.theirs) == (mine, theirs) { linked.got = linked.got.max(changes.next) })?;
        if news.memories || news.chats {
            self.tell_link(json!({"kind": "records", "memories": news.memories, "chats": news.chats}));
        }
        Ok(())
    }

    /// Opens a connection and greets, which every conversation starts with.
    async fn link_talk(&self, id: &str) -> Result<(Line, (u32, u32))> {
        let mut line = self.link_line(id).await?;
        let share = self.linked_one(id)?.share;
        let hello = ask(&mut line, &Request::Hello(self.hello(share))).await?;
        let hello = serde_json::from_value(hello).map_err(|error| error.to_string())?;
        let address = line.address().ok_or("The connection ended.")?;
        let shares = self.greeted(id, &hello, address)?;
        Ok((line, shares))
    }

    /// Brings one device and this one to the same state.
    async fn link_sync(&self, id: &str) -> Result<()> {
        let (mut line, (mine, theirs)) = self.link_talk(id).await?;
        let may = self.sharing(mine, theirs)?;
        if !may(MEMORY) && !may(CHATS) {
            // Until a switch changes, there is no reason to call again for every change.
            let newest = self.0.store()?.newest()?;
            self.change_linked(id, |linked| if (linked.share, linked.theirs) == (mine, theirs) { linked.sent = newest })?;
            return Ok(());
        }
        loop {
            let after = self.linked_one(id)?.got;
            let changes: Changes = serde_json::from_value(ask(&mut line, &Request::Pull { after }).await?).map_err(|error| error.to_string())?;
            self.take_changes(id, &changes, (mine, theirs))?;
            if !changes.more {
                break;
            }
        }
        loop {
            let after = self.linked_one(id)?.sent;
            let changes = self.0.store()?.changes(after, |kind| may(share_of(kind)))?;
            let (next, more) = (changes.next, changes.more);
            if next > after {
                ask(&mut line, &Request::Push { changes }).await?;
                self.change_linked(id, |linked| if (linked.share, linked.theirs) == (mine, theirs) { linked.sent = linked.sent.max(next) })?;
            }
            if !more {
                return Ok(());
            }
        }
    }

    /// Visits the devices that are due: all of them now and then, and those that are there as soon as something changed.
    pub async fn link_round(&self, now: bool) {
        let (Ok(linked), Ok(newest)) = (self.linked(), self.0.store().and_then(|store| store.newest())) else { return };
        for (id, linked) in linked {
            let due = {
                let mut state = lock(&self.link().state);
                let online = state.seen.get(&id).is_some_and(|seen| seen.last.elapsed() < ONLINE_FOR);
                let due = now || state.tried.get(&id).is_none_or(|last| last.elapsed() > SYNC_EVERY) || (online && newest > linked.sent);
                if due {
                    state.tried.insert(id.clone(), Instant::now());
                }
                due
            };
            if due && let Err(problem) = self.link_sync(&id).await {
                let online = lock(&self.link().state).seen.remove(&id).is_some();
                if online {
                    self.tell_link(json!({"kind": "changed", "problem": format!("{}: {problem}", linked.name)}));
                }
            }
        }
    }

    /// Takes one call from another device.
    async fn answer_link(&self, stream: TcpStream, from: IpAddr) {
        let Ok(keys) = self.link_keys() else { return };
        let code = self.shown_code();
        let mut line = match stella_link::answer(stream, &keys, code.as_deref()).await {
            Ok(Caller::Known(line)) if self.linked_one(&stella_link::id(&line.them)).is_ok() => line,
            Ok(Caller::New(mut line)) => {
                // A code links one device.
                lock(&self.link().state).code = None;
                let Ok(message) = line.receive().await else { return };
                let Ok(Request::Hello(hello)) = serde_json::from_slice(&message) else { return };
                let answer = self.add_linked(&line, &hello, from).map(|()| json!(self.hello(EVERYTHING)));
                if reply(&mut line, answer).await.is_err() {
                    return;
                }
                line
            }
            Ok(Caller::Wrong) => {
                let mut state = lock(&self.link().state);
                if let Some(code) = &mut state.code {
                    code.tries += 1;
                    if code.tries >= MOST_TRIES {
                        state.code = None;
                    }
                }
                return;
            }
            _ => return,
        };
        let id = stella_link::id(&line.them);
        // Nothing is shared before the other device has said what it shares.
        let mut shares = (0, 0);
        while let Ok(message) = line.receive().await {
            let answer = match serde_json::from_slice(&message) {
                Ok(request) => self.serve_link(&id, from, request, &mut shares),
                Err(_) => Err("The other device has another version of Stella. Update both.".into()),
            };
            if reply(&mut line, answer).await.is_err() {
                return;
            }
        }
    }

    fn serve_link(&self, id: &str, from: IpAddr, request: Request, shares: &mut (u32, u32)) -> Result<Value> {
        // It may have been unlinked in the meantime.
        let linked = self.linked_one(id)?;
        let may = self.sharing(shares.0, shares.1)?;
        let allowed = |kind: u32, what: &str| if may(kind) { Ok(()) } else { Err(format!("{what} are not shared between these devices.")) };
        match request {
            Request::Hello(hello) => {
                *shares = self.greeted(id, &hello, from)?;
                Ok(json!(self.hello(shares.0)))
            }
            Request::Pull { after } => Ok(json!(self.0.store()?.changes(after, |kind| may(share_of(kind)))?)),
            Request::Push { changes } => self.take_changes(id, &changes, *shares).map(|()| Value::Null),
            Request::Task { task, attempt, goal, role } => {
                allowed(TASKS, "Tasks")?;
                if !lock(&self.link().state).able.ready {
                    return Err("This device has no model for tasks now.".into());
                }
                self.tell_link(json!({"kind": "task", "device": id, "name": linked.name, "task": task, "attempt": attempt, "goal": goal, "role": role}));
                Ok(Value::Null)
            }
            Request::Result { task, attempt, ok, text } => {
                self.tell_link(json!({"kind": "result", "device": id, "task": task, "attempt": attempt, "ok": ok, "text": text}));
                Ok(Value::Null)
            }
            Request::Text { text } => {
                allowed(FILES, "Files and texts")?;
                self.tell_link(json!({"kind": "text", "name": linked.name, "text": text}));
                Ok(Value::Null)
            }
            Request::File { name, bytes } => {
                allowed(FILES, "Files and texts")?;
                let bytes = BASE64.decode(bytes).map_err(|_| "The file was damaged on its way.")?;
                let (folder, name) = (self.0.folder()?, file_name(&name));
                let (stem, end) = name.rsplit_once('.').map_or((name.clone(), String::new()), |(stem, end)| (stem.into(), format!(".{end}")));
                let taken: Vec<String> = folder.list()?.into_iter().map(|file| file.path.to_lowercase()).collect();
                let names = (1..).map(|n| if n == 1 { format!("Received/{name}") } else { format!("Received/{stem} ({n}){end}") });
                let path = names.into_iter().find(|path| !taken.contains(&path.to_lowercase())).expect("numbers never end");
                folder.write(&path, &bytes)?;
                self.tell_link(json!({"kind": "file", "name": linked.name, "path": path}));
                Ok(Value::Null)
            }
            Request::Unlink => self.forget_linked(id).map(|()| Value::Null),
        }
    }

    async fn link_ask(&self, id: &str, request: Request) -> Result<()> {
        let (mut line, _) = self.link_talk(id).await?;
        ask(&mut line, &request).await.map(|_| ())
    }

    pub async fn link_text(&self, id: &str, text: String) -> Result<()> {
        self.link_ask(id, Request::Text { text }).await
    }

    /// Sends a file of Stella's own folder.
    pub async fn link_file(&self, id: &str, path: String) -> Result<()> {
        let bytes = self.0.folder()?.read(&path)?;
        if bytes.len() > LARGEST_FILE {
            return Err("Only files up to 25 MB can be sent.".into());
        }
        self.link_ask(id, Request::File { name: path, bytes: BASE64.encode(bytes) }).await
    }

    pub async fn link_result(&self, id: &str, task: String, attempt: u32, ok: bool, text: String) -> Result<()> {
        self.link_ask(id, Request::Result { task, attempt, ok, text }).await
    }

    /// Gives a task to `device`, or to the one that suits it best. Null if none can take it now. `{"here": true}` if this
    /// device is the best one.
    pub async fn link_task(&self, task: String, goal: String, role: Option<String>, device: Option<String>, held: Held) -> Result<Value> {
        let rules = self.link_rules()?;
        let id = match device {
            Some(id) => id,
            None => {
                let linked: HashMap<String, Linked> = self.linked()?.into_iter().collect();
                let own = self.hello(0).able;
                let state = lock(&self.link().state);
                let mut names = vec![None];
                let mut devices = vec![as_device(0, own)];
                for (id, seen) in &state.seen {
                    let shared = linked.get(id).is_some_and(|linked| rules.may_share(TASKS, linked.share, linked.theirs));
                    if shared && seen.last.elapsed() < ONLINE_FOR {
                        names.push(Some(id.clone()));
                        devices.push(as_device(number(id), seen.able));
                    }
                }
                match rules.pick(&devices, &Task { abilities: HAS_MODEL, heavy: 1, ..Task::default() }) {
                    None => return Ok(Value::Null),
                    Some(best) => match names.swap_remove(best) {
                        Some(id) => id,
                        None => return Ok(json!({"here": true})),
                    },
                }
            }
        };
        let mut claim = held.claim();
        if !rules.claim(&mut claim, number(&id), now_ms(), TASK_MS) {
            return Ok(Value::Null);
        }
        let name = self.linked_one(&id)?.name;
        match self.link_ask(&id, Request::Task { task, attempt: claim.attempt, goal, role }).await {
            Ok(()) => Ok(json!({"device": id, "name": name, "held": Held::from(claim)})),
            Err(_) => Ok(Value::Null),
        }
    }

    /// Whether a result is the one that is waited for. One of an earlier attempt isn't.
    pub fn link_finish(&self, held: Held, id: &str, attempt: u32) -> Result<bool> {
        Ok(self.link_rules()?.finish(&mut held.claim(), number(id), attempt))
    }
}

/// Who holds a task, for the screen. Its numbers are too large for JavaScript, so the device is written as text.
#[derive(Serialize, Deserialize, Default)]
pub struct Held {
    device: String,
    until: u64,
    attempt: u32,
    state: u32,
}

impl Held {
    fn claim(&self) -> Claim {
        Claim { device: number(&self.device), until_ms: self.until, attempt: self.attempt, state: self.state }
    }
    fn from(claim: Claim) -> Held {
        Held { device: format!("{:016x}", claim.device), until: claim.until_ms, attempt: claim.attempt, state: claim.state }
    }
}

fn number(id: &str) -> u64 {
    u64::from_str_radix(id, 16).unwrap_or_default()
}

fn as_device(id: u64, able: Able) -> Device {
    Device {
        id,
        free_bytes: able.free,
        abilities: if able.ready { HAS_MODEL } else { 0 },
        // Nobody has measured it, so they all count the same.
        tokens_per_second: 10,
        battery_percent: able.battery,
        flags: UNMETERED | if able.charging { PLUGGED_IN } else { 0 },
        running_tasks: able.running,
    }
}

async fn connect(address: SocketAddr) -> Result<TcpStream> {
    let silent = || "The other device doesn't answer.".to_string();
    timeout(Duration::from_secs(3), TcpStream::connect(address)).await.map_err(|_| silent())?.map_err(|_| silent())
}

async fn reply(line: &mut Line, answer: Result<Value>) -> Result<()> {
    let answer = match answer {
        Ok(value) => json!({"ok": value}),
        Err(error) => json!({"error": error}),
    };
    line.send(answer.to_string().as_bytes()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Command, Places};
    use std::path::{Path, PathBuf};
    use std::sync::Arc;

    /// A Stella with its own data, and the events it got.
    struct Test {
        app: App,
        events: Arc<Mutex<Vec<Value>>>,
        folder: PathBuf,
        port: u16,
    }

    async fn call(app: &App, command: Value) -> Result<Value> {
        let command: Command = serde_json::from_value(command).map_err(|error| error.to_string())?;
        app.call(command, Arc::new(|_| true)).await
    }

    impl Test {
        async fn start(name: &'static str, engines: &Path) -> Test {
            let folder = std::env::temp_dir().join(format!("stella-link-{}-{name}", std::process::id()));
            let app = App::new(Places { engines: engines.into(), data: folder.join("data"), files: folder.join("files") });
            let events = Arc::new(Mutex::new(Vec::new()));
            let (running, list) = (app.clone(), events.clone());
            tokio::spawn(async move {
                let show: Show = Arc::new(move |event| {
                    lock(&list).push(event);
                    true
                });
                running.link_on(name, 0, show).await.unwrap();
            });
            let port = loop {
                tokio::time::sleep(Duration::from_millis(20)).await;
                if let Some(port) = lock(&app.link().state).port {
                    break port;
                }
            };
            app.link_able(Able { ready: true, running: 0, battery: 100, charging: true, free: 0 });
            Test { app, events, folder, port }
        }
        async fn wait(&self, kind: &str) -> Value {
            for _ in 0..250 {
                if let Some(event) = lock(&self.events).iter().find(|event| event["kind"] == kind) {
                    return event.clone();
                }
                tokio::time::sleep(Duration::from_millis(40)).await;
            }
            panic!("no event {kind} in {:?}", lock(&self.events));
        }
        async fn memories(&self) -> Vec<String> {
            let all = call(&self.app, json!({"command": "memories"})).await.unwrap();
            all.as_array().unwrap().iter().map(|memory| memory["text"].as_str().unwrap().to_string()).collect()
        }
    }

    /// Needs the Blood core: set STELLA_CORE to the folder that has it.
    #[tokio::test(flavor = "multi_thread")]
    async fn two_devices_work_together() {
        let Ok(core) = std::env::var("STELLA_CORE") else { return };
        let core = Path::new(&core);
        let (pc, phone) = (Test::start("PC", core).await, Test::start("Phone", core).await);
        call(&pc.app, json!({"command": "add_memory", "text": "I like tea"})).await.unwrap();
        let address = format!("127.0.0.1:{}", pc.port);

        assert!(phone.app.link_join("AAAAA-AAAAA", Some(&address)).await.is_err());
        let code = pc.app.link_code(true).unwrap()["code"].as_str().unwrap().to_string();
        assert!(phone.app.link_join("AAAAA-AAAAA", Some(&address)).await.unwrap_err().contains("wrong"));
        let linked = phone.app.link_join(&code, Some(&address)).await.unwrap();
        assert_eq!(linked["name"], "PC");
        assert_eq!(pc.wait("linked").await["name"], "Phone");
        // The code is used up.
        assert!(phone.app.link_join(&code, Some(&address)).await.is_err());

        // Memories and chats arrive by themselves.
        phone.wait("records").await;
        assert_eq!(phone.memories().await, ["I like tea"]);
        call(&phone.app, json!({"command": "begin", "chatId": null, "question": "Remember that I like cake"})).await.unwrap();
        pc.wait("records").await;
        assert!(pc.memories().await.iter().any(|text| text.contains("cake")));
        assert_eq!(call(&pc.app, json!({"command": "chats", "search": "cake"})).await.unwrap().as_array().unwrap().len(), 1);

        // Text, files and tasks.
        let pc_id = linked["id"].as_str().unwrap();
        let phone_id = pc.app.linked().unwrap()[0].0.clone();
        phone.app.link_text(pc_id, "https://example.com".into()).await.unwrap();
        assert_eq!(pc.wait("text").await["text"], "https://example.com");
        call(&phone.app, json!({"command": "write_file", "path": "notes/a.txt", "bytes": "aGk="})).await.unwrap();
        phone.app.link_file(pc_id, "notes/a.txt".into()).await.unwrap();
        assert_eq!(pc.wait("file").await["path"], "Received/a.txt");
        phone.app.link_file(pc_id, "notes/a.txt".into()).await.unwrap();
        assert_eq!(call(&pc.app, json!({"command": "read_file", "path": "Received/a (2).txt"})).await.unwrap(), "aGk=");

        let given = phone.app.link_task("t1".into(), "Count".into(), None, Some(pc_id.into()), Held::default()).await.unwrap();
        let task = pc.wait("task").await;
        assert_eq!((&task["goal"], &task["attempt"], &given["name"]), (&json!("Count"), &json!(1), &json!("PC")));
        let held = || serde_json::from_value::<Held>(given["held"].clone()).unwrap();
        // While one device holds it, no other gets it.
        assert!(phone.app.link_task("t1".into(), "Count".into(), None, Some(pc_id.into()), held()).await.unwrap().is_null());
        pc.app.link_result(&phone_id, "t1".into(), 1, true, "3".into()).await.unwrap();
        assert_eq!(phone.wait("result").await["text"], "3");
        assert!(phone.app.link_finish(held(), pc_id, 1).unwrap());
        assert!(!phone.app.link_finish(held(), pc_id, 2).unwrap());
        // A phone with little battery leaves work to the computer.
        phone.app.link_able(Able { ready: true, running: 0, battery: 10, charging: false, free: 0 });
        assert_eq!(phone.app.link_task("t2".into(), "Think".into(), None, None, Held::default()).await.unwrap()["name"], "PC");

        // What is switched off stays where it is.
        pc.app.link_share(&phone_id, EVERYTHING & !MEMORY & !TASKS).unwrap();
        call(&pc.app, json!({"command": "add_memory", "text": "A secret plan"})).await.unwrap();
        pc.app.link_round(true).await;
        phone.app.link_round(true).await;
        assert!(!phone.memories().await.iter().any(|text| text.contains("secret")));
        assert!(phone.app.link_task("t3".into(), "No".into(), None, Some(pc_id.into()), Held::default()).await.unwrap().is_null());

        // The keys can't be read by the screen, and so by no skill.
        for command in [json!({"command": "setting", "scope": "link", "key": "keys"}), json!({"command": "set_setting", "scope": "link", "key": "keys", "value": null})] {
            assert!(call(&pc.app, command).await.is_err());
        }

        // Unlinking reaches the other side, and the door stays closed.
        phone.app.unlink(pc_id).await.unwrap();
        assert!(phone.app.linked().unwrap().is_empty() && pc.app.linked().unwrap().is_empty());
        pc.app.link_off();
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!(pc.app.link_state().unwrap()["on"], false);
        phone.app.link_off();
        tokio::time::sleep(Duration::from_millis(100)).await;
        for test in [pc, phone] {
            let folder = test.folder.clone();
            drop(test);
            let _ = std::fs::remove_dir_all(folder);
        }
    }

    #[test]
    fn names_of_files_stay_in_their_folder() {
        for (given, name) in [("a/b.txt", "b.txt"), ("..\\..\\x.exe", "x.exe"), ("..", "file"), ("a:b?.txt", "a_b_.txt"), ("", "file")] {
            assert_eq!(file_name(given), name);
        }
    }
}
