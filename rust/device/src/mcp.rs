//! Connections to MCP servers: programs on this computer, or addresses on the internet.
//! What the messages mean is decided in `shared/mcp`. This only carries them.

use crate::{Result, client};
use reqwest::{Client, Url, redirect::Policy};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::oneshot;

/// The first start of a program may download it.
const PATIENCE: Duration = Duration::from_secs(90);
const LARGEST: usize = 8 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Server {
    Program {
        command: String,
        #[serde(default)]
        args: Vec<String>,
    },
    Web {
        url: String,
    },
}

/// Environment variables for a program, headers for an address. They hold keys, so they are kept apart from the rest.
pub type Keys = BTreeMap<String, String>;

type Pending = Arc<Mutex<HashMap<String, oneshot::Sender<Value>>>>;

struct Program {
    input: Arc<tokio::sync::Mutex<ChildStdin>>,
    pending: Pending,
    // The program ends when this is dropped.
    _child: Child,
}

struct Web {
    client: Client,
    url: Url,
    keys: Keys,
    session: Mutex<Option<String>>,
    /// What both sides agreed on at the start.
    version: Mutex<Option<String>>,
}

enum Link {
    Program(Program),
    Web(Web),
}

pub struct Connection(Link);

fn valid(text: &str) -> bool {
    !text.trim().is_empty() && !text.contains(['\0', '\n', '\r'])
}

impl Server {
    /// Checks the server and returns it in words, for the question whether the user wants it.
    pub fn describe(&self) -> Result<String> {
        match self {
            Server::Program { command, args } => {
                if !valid(command) || args.iter().any(|arg| arg.contains(['\0', '\n', '\r'])) {
                    return Err("That is not a command.".into());
                }
                let words = std::iter::once(command).chain(args).map(|word| if word.contains(' ') { format!("\"{word}\"") } else { word.clone() });
                Ok(words.collect::<Vec<_>>().join(" "))
            }
            Server::Web { url } => {
                let parsed = Url::parse(url).map_err(|_| "That is not a web address.")?;
                let local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
                if parsed.scheme() != "https" && !(local && parsed.scheme() == "http") {
                    return Err("The address must start with https, unless it is on this computer.".into());
                }
                Ok(parsed.into())
            }
        }
    }
}

/// The name of a request, so that its answer can be recognised. Numbers and text are different.
fn id_of(message: &Value) -> Option<String> {
    message.get("id").filter(|id| !id.is_null()).map(Value::to_string)
}

fn is_answer(message: &Value) -> bool {
    message.get("method").is_none() && id_of(message).is_some()
}

fn start(command: &str, args: &[String], keys: &Keys) -> std::io::Result<Child> {
    let mut start = Command::new(command);
    start.args(args).envs(keys).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    start.creation_flags(0x0800_0000); // No console window.
    start.spawn()
}

/// Reads what the program says until it ends. Whoever still waits then gets an error, because their sender is dropped.
async fn listen(output: tokio::process::ChildStdout, input: Arc<tokio::sync::Mutex<ChildStdin>>, pending: Pending) {
    let mut lines = BufReader::new(output).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        // Some programs also print other text here.
        let Ok(message) = serde_json::from_str::<Value>(&line) else { continue };
        if is_answer(&message) {
            let waiting = id_of(&message).and_then(|id| pending.lock().unwrap().remove(&id));
            if let Some(waiting) = waiting {
                let _ = waiting.send(message);
            }
        } else if let (Some(id), Some(method)) = (message.get("id"), message.get("method")) {
            // Stella offers servers nothing, but they may check that it is still there.
            let reply = if method == "ping" {
                json!({"jsonrpc": "2.0", "id": id, "result": {}})
            } else {
                json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": "Not supported"}})
            };
            let _ = input.lock().await.write_all(format!("{reply}\n").as_bytes()).await;
        }
    }
    pending.lock().unwrap().clear();
}

impl Connection {
    pub async fn open(server: &Server, keys: Keys) -> Result<Connection> {
        server.describe()?;
        Ok(Connection(match server {
            Server::Program { command, args } => {
                let mut child = start(command, args, &keys);
                // Tools of Node such as npx are scripts on Windows, which are only found by their full name.
                if cfg!(windows) && child.as_ref().is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound) {
                    child = start(&format!("{command}.cmd"), args, &keys);
                }
                let mut child = child.map_err(|error| match error.kind() {
                    std::io::ErrorKind::NotFound => format!("This server needs the program \"{command}\", which is not installed."),
                    _ => format!("\"{command}\" could not be started: {error}"),
                })?;
                let input = Arc::new(tokio::sync::Mutex::new(child.stdin.take().ok_or("The program can't be reached.")?));
                let output = child.stdout.take().ok_or("The program can't be reached.")?;
                let pending = Pending::default();
                tokio::spawn(listen(output, input.clone(), pending.clone()));
                Link::Program(Program { input, pending, _child: child })
            }
            Server::Web { url } => Link::Web(Web {
                // Another address must not get the user's keys.
                client: client().redirect(Policy::none()).timeout(PATIENCE).build().map_err(|error| error.to_string())?,
                url: Url::parse(url).map_err(|error| error.to_string())?,
                keys,
                session: Mutex::new(None),
                version: Mutex::new(None),
            }),
        }))
    }

    /// Sends a message. Returns the answer, or null if the message doesn't ask for one.
    pub async fn send(&self, message: &Value) -> Result<Value> {
        match &self.0 {
            Link::Program(program) => program.send(message).await,
            Link::Web(web) => web.send(message).await,
        }
    }
}

impl Program {
    async fn send(&self, message: &Value) -> Result<Value> {
        let ended = || "The server has stopped.".to_string();
        let waiting = id_of(message).map(|id| {
            let (sender, receiver) = oneshot::channel();
            self.pending.lock().unwrap().insert(id.clone(), sender);
            (id, receiver)
        });
        self.input.lock().await.write_all(format!("{message}\n").as_bytes()).await.map_err(|_| ended())?;
        let Some((id, receiver)) = waiting else { return Ok(Value::Null) };
        match tokio::time::timeout(PATIENCE, receiver).await {
            Ok(answer) => answer.map_err(|_| ended()),
            Err(_) => {
                self.pending.lock().unwrap().remove(&id);
                Err("The server took too long.".into())
            }
        }
    }
}

/// The answer to `id` in a stream of events, as soon as it is complete.
fn find_event(stream: &str, id: &str) -> Option<Value> {
    stream.replace("\r\n", "\n").split_inclusive("\n\n").filter(|event| event.ends_with("\n\n")).find_map(|event| {
        let data: Vec<&str> = event.lines().filter_map(|line| line.strip_prefix("data:")).map(|line| line.strip_prefix(' ').unwrap_or(line)).collect();
        serde_json::from_str::<Value>(&data.join("\n")).ok().filter(|message| is_answer(message) && id_of(message).as_deref() == Some(id))
    })
}

impl Web {
    async fn send(&self, message: &Value) -> Result<Value> {
        let answer = self.ask(message).await?;
        if let Some(version) = answer.pointer("/result/protocolVersion").and_then(Value::as_str) {
            *self.version.lock().unwrap() = Some(version.into());
        }
        Ok(answer)
    }

    async fn ask(&self, message: &Value) -> Result<Value> {
        let host = self.url.host_str().unwrap_or_default();
        let lost = |error: reqwest::Error| format!("{host} can't be reached: {}", error.without_url());
        let mut request = self.client.post(self.url.clone()).header("accept", "application/json, text/event-stream").header("content-type", "application/json");
        for (name, value) in &self.keys {
            request = request.header(name, value);
        }
        if let Some(session) = self.session.lock().unwrap().clone() {
            request = request.header("mcp-session-id", session);
        }
        if let Some(version) = self.version.lock().unwrap().clone() {
            request = request.header("mcp-protocol-version", version);
        }
        let mut response = request.body(message.to_string()).send().await.map_err(lost)?;
        match response.status().as_u16() {
            200..300 => {}
            401 | 403 => return Err(format!("{host} refused. Check the key for this server.")),
            status => return Err(format!("{host} answered with error {status}.")),
        }
        if let Some(session) = response.headers().get("mcp-session-id").and_then(|value| value.to_str().ok()) {
            *self.session.lock().unwrap() = Some(session.into());
        }
        let Some(id) = id_of(message) else { return Ok(Value::Null) };
        let events = response.headers().get("content-type").is_some_and(|kind| kind.as_bytes().starts_with(b"text/event-stream"));
        let mut body = Vec::new();
        while let Some(part) = response.chunk().await.map_err(lost)? {
            body.extend_from_slice(&part);
            if body.len() > LARGEST {
                return Err(format!("{host} sent too much."));
            }
            // The server may keep the stream open after the answer.
            if let Some(answer) = events.then(|| find_event(&String::from_utf8_lossy(&body), &id)).flatten() {
                return Ok(answer);
            }
        }
        if events {
            return Err(format!("{host} sent no answer."));
        }
        serde_json::from_slice(&body).map_err(|_| format!("{host} sent an answer that is not MCP."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn servers_are_checked() {
        let web = |url: &str| Server::Web { url: url.into() }.describe();
        assert!(web("https://example.com/mcp").is_ok() && web("http://localhost:3000/mcp").is_ok());
        assert!(web("http://example.com/mcp").is_err() && web("file:///x").is_err());
        let program = Server::Program { command: "npx".into(), args: vec!["-y".into(), "a b".into()] };
        assert_eq!(program.describe().unwrap(), "npx -y \"a b\"");
        assert_eq!(serde_json::to_value(&program).unwrap(), json!({"kind": "program", "command": "npx", "args": ["-y", "a b"]}));
    }

    #[test]
    fn events_are_read_when_complete() {
        let stream = "event: message\r\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\"}\r\n\r\ndata: {\"id\":7,\r\ndata: \"result\":{\"a\":1}}\r\n\r\n";
        assert_eq!(find_event(stream, "7").unwrap()["result"]["a"], 1);
        assert_eq!(find_event(stream, "8"), None);
        assert_eq!(find_event(&stream[..stream.len() - 2], "7"), None);
    }

    #[tokio::test]
    async fn a_program_answers_and_its_end_is_noticed() {
        // A server that prints other text, asks a question itself, and stops when told to.
        let script = r#"
            const lines = require('readline').createInterface({ input: process.stdin })
            console.log('starting up')
            lines.on('line', (line) => {
                const m = JSON.parse(line)
                if (m.method === 'exit') process.exit()
                if (m.method === 'echo') {
                    console.log(JSON.stringify({ jsonrpc: '2.0', id: 'q', method: 'ping' }))
                    globalThis.asked = m.id
                }
                if (m.id === 'q') console.log(JSON.stringify({ jsonrpc: '2.0', id: globalThis.asked, result: { key: process.env.STELLA_TEST_KEY, pong: m.result } }))
            })"#;
        let server = Server::Program { command: "node".into(), args: vec!["-e".into(), script.into()] };
        // `describe` refuses commands with line breaks, as a dialog would not show them well.
        assert!(server.describe().is_err());
        let Server::Program { command, .. } = &server else { unreachable!() };
        let server = Server::Program { command: command.clone(), args: vec!["-e".into(), script.replace('\n', ";")] };
        let link = Connection::open(&server, Keys::from([("STELLA_TEST_KEY".into(), "k".into())])).await.unwrap();
        let answer = link.send(&json!({"jsonrpc": "2.0", "id": 1, "method": "echo"})).await.unwrap();
        assert_eq!(answer["result"], json!({"key": "k", "pong": {}}));
        assert_eq!(link.send(&json!({"jsonrpc": "2.0", "method": "note"})).await.unwrap(), Value::Null);
        assert_eq!(link.send(&json!({"jsonrpc": "2.0", "id": 2, "method": "exit"})).await.unwrap_err(), "The server has stopped.");
        let missing = Server::Program { command: "stella-no-such-program".into(), args: vec![] };
        assert!(Connection::open(&missing, Keys::new()).await.err().unwrap().contains("not installed"));
    }
}
