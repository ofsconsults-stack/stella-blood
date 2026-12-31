//! Models on the servers of other companies, or on a server of the user. Keys stay on this side of the app: the screen
//! names a provider, and only its own address ever gets its key.

use crate::Show;
use crate::chat::{Done, Reply};
use chat_format::{Call, Message};
use reqwest::{RequestBuilder, Response, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::sync::LazyLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Also read by the screens, so that there is only one list.
static PROVIDERS: LazyLock<Vec<Provider>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../../../shared/models/providers.json")).expect("providers.json is wrong"));

const CLAUDE_VERSION: &str = "2026-10-21";
/// Claude needs a limit. Every model that is still served can write this much.
const CLAUDE_LONGEST: u32 = 32_000;
const LARGEST: usize = 32 * 1024 * 1024;

#[derive(Deserialize)]
struct Provider {
    id: String,
    name: String,
    base: String,
    #[serde(default)]
    format: Format,
    models: Option<String>,
}

#[derive(Deserialize, Default, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Format {
    #[default]
    OpenAi,
    Anthropic,
}

/// What the user entered to use a provider.
#[derive(Deserialize, Serialize, Default, Clone)]
pub struct Access {
    #[serde(default)]
    key: String,
    /// Only for the user's own server. It is kept with the key, so that no one can send the key to another address.
    #[serde(default)]
    address: String,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CloudModel {
    id: String,
    name: String,
    /// In tokens. 0 if the provider doesn't say.
    context: u64,
    can_think_longer: bool,
    can_use_tools: bool,
    can_see_pictures: bool,
    free: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    provider: String,
    model: String,
    messages: Vec<Message>,
    tools: Vec<Value>,
    think_longer: bool,
}

impl Question {
    pub fn provider(&self) -> &str {
        &self.provider
    }
}

struct Connection {
    provider: &'static Provider,
    base: String,
    key: String,
}

/// Plain http is only for servers at home, where nobody else can listen.
fn own_address(address: &str) -> Result<String, String> {
    let address = address.trim().trim_end_matches('/');
    let url = Url::parse(address).map_err(|_| "Enter the full address of the server, such as http://localhost:11434/v1.")?;
    let host = url.host_str().unwrap_or_default().trim_matches(['[', ']']);
    let near = host == "localhost" || host.ends_with(".local") || host.parse().is_ok_and(stella_device::lan::is_near);
    match url.scheme() {
        "https" => {}
        "http" if near => {}
        _ => return Err("A server outside your home network needs an address that starts with https.".into()),
    }
    if url.query().is_some() || url.fragment().is_some() || !url.username().is_empty() {
        return Err("The address must not have a question mark, # or a user name.".into());
    }
    Ok(if url.path() == "/" { format!("{address}/v1") } else { address.to_string() })
}

impl Connection {
    fn new(id: &str, access: &Access) -> Result<Connection, String> {
        let provider = PROVIDERS.iter().find(|provider| provider.id == id).ok_or("There is no such provider.")?;
        let key = access.key.trim().to_string();
        if provider.base.is_empty() {
            return Ok(Connection { provider, base: own_address(&access.address)?, key });
        }
        if key.is_empty() {
            return Err(format!("Add your {} key on the Models page first.", provider.name));
        }
        Ok(Connection { provider, base: provider.base.clone(), key })
    }

    fn sign(&self, request: RequestBuilder) -> RequestBuilder {
        match self.provider.format {
            Format::Anthropic => request.header("x-api-key", &self.key).header("anthropic-version", CLAUDE_VERSION),
            Format::OpenAi if self.key.is_empty() => request,
            Format::OpenAi => request.bearer_auth(&self.key),
        }
    }

    async fn send(&self, request: RequestBuilder) -> Result<Response, String> {
        let name = &self.provider.name;
        let response = self.sign(request).send().await.map_err(|error| self.lost(error))?;
        let status = response.status();
        if status.is_success() {
            return Ok(response);
        }
        let said = self.explain(&response.text().await.unwrap_or_default());
        Err(match status {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => format!("{name} did not accept your key.{said}"),
            StatusCode::PAYMENT_REQUIRED => format!("Your {name} account has no credit left.{said}"),
            StatusCode::TOO_MANY_REQUESTS => format!("You have reached a limit of {name}. Wait a moment, or check your plan.{said}"),
            StatusCode::NOT_FOUND => format!("{name} doesn't have this model any more, or your key can't use it.{said}"),
            _ if status.is_redirection() => format!("{name} has moved to another address."),
            _ => format!("{name} answered with error {}.{said}", status.as_u16()),
        })
    }

    fn lost(&self, error: reqwest::Error) -> String {
        let why = if error.is_timeout() { "It took too long to answer" } else { "Check your connection" };
        format!("{} can't be reached. {why}.", self.provider.name)
    }

    /// The provider's own words, without the key, which some of them repeat.
    fn explain(&self, body: &str) -> String {
        let json: Value = serde_json::from_str(body).unwrap_or_default();
        let json = if json.is_array() { &json[0] } else { &json };
        let error = &json["error"];
        let said = [&error["message"], error, &json["message"], &json["detail"]].into_iter().find_map(Value::as_str).unwrap_or_default();
        let said = if self.key.is_empty() { said.to_string() } else { said.replace(&self.key, "…") };
        match said.trim().trim_end_matches('.') {
            "" => String::new(),
            said => format!(" It says: {}.", said.chars().take(300).collect::<String>()),
        }
    }
}

fn client() -> Result<reqwest::Client, String> {
    // A redirect would take the key to another address.
    let builder = stella_device::client().user_agent("Stella/0.1").redirect(reqwest::redirect::Policy::none());
    // Models that think may be silent for minutes.
    builder.connect_timeout(Duration::from_secs(15)).read_timeout(Duration::from_secs(300)).build().map_err(|error| error.to_string())
}

/// Also shows whether the key works.
pub async fn models(provider: &str, access: &Access) -> Result<Vec<CloudModel>, String> {
    let to = Connection::new(provider, access)?;
    let url = to.provider.models.clone().unwrap_or_else(|| format!("{}/models", to.base));
    let url = if to.provider.format == Format::Anthropic { format!("{url}?limit=1000") } else { url };
    let mut response = to.send(client()?.get(url).timeout(Duration::from_secs(40))).await?;
    let mut body = Vec::new();
    while let Some(part) = response.chunk().await.map_err(|error| to.lost(error))? {
        body.extend_from_slice(&part);
        if body.len() > LARGEST {
            return Err(format!("{} sent too much.", to.provider.name));
        }
    }
    let json: Value = serde_json::from_slice(&body).map_err(|_| format!("{} did not send a list of models.", to.provider.name))?;
    let models = read_models(provider, &json);
    if models.is_empty() { Err(format!("{} has no chat models for this key.", to.provider.name)) } else { Ok(models) }
}

fn read_models(provider: &str, json: &Value) -> Vec<CloudModel> {
    /// Parts of the names of models that can't chat.
    const OTHERS: [&str; 22] = [
        "embed", "whisper", "tts", "rerank", "moderation", "dall-e", "image", "transcri", "speech", "guard", "ocr", "realtime", "sora", "veo-", "imagen", "audio", "babbage",
        "davinci", "bge-", "flux", "diffusion", "reward",
    ];
    /// Parts of the names of models that see pictures.
    const SEE: [&str; 14] =
        ["gpt-4o", "gpt-4.1", "gpt-5", "gpt-6", "gemini-", "claude-", "vision", "-vl", "pixtral", "llava", "gemma-3", "llama-4", "scout", "maverick"];
    let list = [&json["data"], &json["models"], json].into_iter().find_map(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    let mut models: Vec<CloudModel> = Vec::new();
    for entry in list {
        let Some(id) = entry["id"].as_str().or(entry["name"].as_str()) else { continue };
        let id = id.strip_prefix("models/").unwrap_or(id);
        let small = id.to_lowercase();
        let writes = entry["architecture"]["output_modalities"].as_array().or(entry["modalities"]["output"].as_array());
        let kind = entry["type"].as_str().unwrap_or("chat");
        let chats = writes.is_none_or(|all| all.iter().any(|one| one == "text")) && matches!(kind, "chat" | "model" | "language" | "text-generation" | "llm");
        if !chats || OTHERS.iter().any(|other| small.contains(other)) || models.iter().any(|known| known.id == id) {
            continue;
        }
        let servers = entry["providers"].as_array().map(Vec::as_slice).unwrap_or_default();
        let has = |what: &str| entry["supported_parameters"].as_array().map(|all| all.iter().any(|one| one == what));
        let context = ["context_length", "context_window", "max_input_tokens", "max_context_length", "max_model_len"].iter().find_map(|key| entry[key].as_u64());
        let context = context.or(entry["limit"]["context"].as_u64()).or_else(|| servers.iter().filter_map(|server| server["context_length"].as_u64()).max());
        let claude = &entry["capabilities"];
        let thinks = match provider {
            "anthropic" => claude["effort"]["high"]["supported"] == true && claude["thinking"]["types"]["adaptive"]["supported"] == true,
            "openai" => small.starts_with("gpt-5") || small.starts_with("gpt-6") || small.starts_with('o'),
            "google" => small.starts_with("gemini-"),
            // Others may refuse a setting that they don't know, so it is only offered where they say so.
            _ => has("reasoning_effort") == Some(true) || has("reasoning") == Some(true) || entry["reasoning"]["supported_efforts"].is_array(),
        };
        let tools = has("tools").or(entry["capabilities"]["tools"]["supported"].as_bool());
        let tools = tools.unwrap_or(servers.is_empty() || servers.iter().any(|server| server["supports_tools"] == true));
        let reads = [&entry["architecture"]["input_modalities"], &entry["input_modalities"], &entry["modalities"]["input"]].into_iter().find_map(Value::as_array);
        let sees = reads.map(|all| all.iter().any(|one| one == "image")).or(entry["capabilities"]["image_input"]["supported"].as_bool()).or(entry["capabilities"]["vision"].as_bool());
        // Others don't say it, but the names of these are known.
        let sees = sees.unwrap_or_else(|| SEE.iter().any(|name| small.contains(name)));
        let price = |key: &str| entry["pricing"][key].as_str().and_then(|price| price.parse::<f64>().ok());
        models.push(CloudModel {
            id: id.to_string(),
            name: entry["display_name"].as_str().or(entry["name"].as_str()).map_or(id, |name| name.strip_prefix("models/").unwrap_or(name)).to_string(),
            context: context.unwrap_or(0),
            can_think_longer: thinks,
            can_use_tools: tools,
            can_see_pictures: sees,
            free: small.ends_with(":free") || small.ends_with("-free") || (price("prompt") == Some(0.0) && price("completion") == Some(0.0)),
        });
    }
    models.sort_by_key(|model| model.name.to_lowercase());
    models
}

/// A tool result belongs to the call at the same place in the message before it.
fn call_id(message: &Message, position: usize) -> String {
    let raw = message.raw.as_ref();
    let openai = raw.and_then(|raw| raw["tool_calls"][position]["id"].as_str());
    let claude = || raw?["content"].as_array()?.iter().filter(|block| block["type"] == "tool_use").nth(position)?["id"].as_str();
    openai.or_else(claude).map_or_else(|| format!("call_{position}"), str::to_string)
}

/// A text, with the pictures before it if there are any.
fn content(message: &Message, format: Format) -> Value {
    if message.pictures.is_empty() {
        return message.content.as_str().into();
    }
    let picture = |address: &String| match (format, address.split_once(";base64,")) {
        (Format::Anthropic, Some((kind, data))) => json!({"type": "image", "source": {"type": "base64", "media_type": kind.trim_start_matches("data:"), "data": data}}),
        _ => json!({"type": "image_url", "image_url": {"url": address}}),
    };
    message.pictures.iter().map(picture).chain([json!({"type": "text", "text": message.content})]).collect()
}

fn openai_messages(messages: &[Message]) -> Vec<Value> {
    let mut all = Vec::new();
    let mut asked: Option<(&Message, usize)> = None;
    for message in messages {
        match (message.role.as_str(), &message.raw) {
            ("tool", _) => {
                let Some((question, position)) = asked.as_mut() else { continue };
                all.push(json!({"role": "tool", "tool_call_id": call_id(question, *position), "content": message.content}));
                *position += 1;
            }
            ("assistant", Some(raw)) => {
                asked = Some((message, 0));
                all.push(raw.clone());
            }
            (role, _) => all.push(json!({"role": role, "content": content(message, Format::OpenAi)})),
        }
    }
    all
}

/// Claude gets the instructions apart, and all results of one round in one message.
fn claude_messages(messages: &[Message]) -> (String, Vec<Value>) {
    let (mut system, mut all) = (String::new(), Vec::<Value>::new());
    let mut asked: Option<(&Message, Vec<Value>)> = None;
    for message in messages {
        if message.role == "tool" {
            let Some((question, results)) = asked.as_mut() else { continue };
            let failed = message.content.starts_with("Error: ");
            results.push(json!({"type": "tool_result", "tool_use_id": call_id(question, results.len()), "content": message.content, "is_error": failed}));
            if results.len() > 1 {
                all.pop();
            }
            all.push(json!({"role": "user", "content": results}));
            continue;
        }
        match (message.role.as_str(), &message.raw) {
            ("system", _) => system.push_str(&message.content),
            ("assistant", Some(raw)) => {
                asked = Some((message, Vec::new()));
                all.push(raw.clone());
            }
            (role, _) => all.push(json!({"role": role, "content": content(message, Format::Anthropic)})),
        }
    }
    (system, all)
}

fn body(format: Format, question: &Question) -> Value {
    if format == Format::OpenAi {
        let mut body = json!({"model": question.model, "messages": openai_messages(&question.messages), "stream": true});
        if !question.tools.is_empty() {
            body["tools"] = json!(question.tools);
        }
        if question.think_longer {
            body["reasoning_effort"] = "high".into();
        }
        return body;
    }
    let (system, messages) = claude_messages(&question.messages);
    let mut body = json!({"model": question.model, "max_tokens": CLAUDE_LONGEST, "stream": true, "messages": messages, "cache_control": {"type": "ephemeral"}});
    if !system.is_empty() {
        body["system"] = system.into();
    }
    if !question.tools.is_empty() {
        let tool = |tool: &Value| json!({"name": tool["function"]["name"], "description": tool["function"]["description"], "input_schema": tool["function"]["parameters"]});
        body["tools"] = question.tools.iter().map(tool).collect();
    }
    if question.think_longer {
        body["thinking"] = json!({"type": "adaptive", "display": "summarized"});
        body["output_config"] = json!({"effort": "high"});
    }
    body
}

/// Puts the pieces of a streamed reply together.
#[derive(Default)]
struct Writer {
    thought: String,
    answer: String,
    /// What the provider sent, to send back after a tool was used. Some of it is signed and must not change.
    raw: Map<String, Value>,
    blocks: Vec<Value>,
    calls: Vec<Value>,
    pieces: u32,
    tokens: Option<u64>,
    why: String,
}

/// Adds to a text inside of a JSON value.
fn add(to: &mut Value, piece: &str) {
    match to {
        Value::String(text) => text.push_str(piece),
        other => *other = piece.into(),
    }
}

impl Writer {
    fn write(&mut self, kind: &str, text: &str, show: &Show) -> bool {
        if text.is_empty() {
            return true;
        }
        self.pieces += 1;
        if kind == "thought" { &mut self.thought } else { &mut self.answer }.push_str(text);
        show(json!({"kind": kind, "text": text}))
    }

    /// False if nobody listens any more.
    fn openai(&mut self, event: &Value, show: &Show) -> bool {
        self.tokens = event["usage"]["completion_tokens"].as_u64().or(self.tokens);
        let choice = &event["choices"][0];
        if let Some(why) = choice["finish_reason"].as_str() {
            self.why = why.to_string();
        }
        let delta = &choice["delta"];
        let mut listening = true;
        for key in ["reasoning_content", "reasoning"] {
            if let Some(text) = delta[key].as_str().filter(|text| !text.is_empty()) {
                add(self.raw.entry(key).or_insert("".into()), text);
                listening &= self.write("thought", text, show);
                break;
            }
        }
        if let Some(details) = delta["reasoning_details"].as_array() {
            if let Value::Array(all) = self.raw.entry("reasoning_details").or_insert(json!([])) {
                all.extend(details.iter().cloned());
            }
        }
        match &delta["content"] {
            Value::String(text) => listening &= self.write("answer", text, show),
            // Mistral sends its thoughts as parts.
            Value::Array(parts) => {
                for part in parts {
                    if let Some(text) = part["text"].as_str() {
                        listening &= self.write("answer", text, show);
                    }
                    for thought in part["thinking"].as_array().into_iter().flatten() {
                        listening &= self.write("thought", thought["text"].as_str().unwrap_or_default(), show);
                    }
                }
            }
            _ => {}
        }
        for piece in delta["tool_calls"].as_array().into_iter().flatten() {
            let id = piece["id"].as_str().filter(|id| !id.is_empty());
            // Some leave the number out and send whole calls.
            let index = piece["index"].as_u64().map_or_else(|| if id.is_some() { self.calls.len() } else { self.calls.len().saturating_sub(1) }, |index| index as usize);
            if index >= 64 {
                continue;
            }
            while self.calls.len() <= index {
                self.calls.push(json!({"id": format!("call_{}", self.calls.len()), "type": "function", "function": {"name": "", "arguments": ""}}));
            }
            let call = &mut self.calls[index];
            if let Some(id) = id {
                call["id"] = id.into();
            }
            for key in ["name", "arguments"] {
                match &piece["function"][key] {
                    Value::String(text) => add(&mut call["function"][key], text),
                    Value::Object(whole) => call["function"][key] = Value::Object(whole.clone()).to_string().into(),
                    _ => {}
                }
            }
            // Gemini signs its calls here.
            if !piece["extra_content"].is_null() {
                call["extra_content"] = piece["extra_content"].clone();
            }
        }
        listening
    }

    fn claude(&mut self, event: &Value, show: &Show) -> bool {
        let index = event["index"].as_u64().unwrap_or(0) as usize;
        match event["type"].as_str().unwrap_or_default() {
            "content_block_start" => {
                let mut block = event["content_block"].clone();
                if block["type"] == "tool_use" {
                    // Arrives as pieces of text.
                    block["input"] = "".into();
                }
                self.blocks.push(block);
            }
            "content_block_delta" => {
                let Some(block) = self.blocks.get_mut(index) else { return true };
                let delta = &event["delta"];
                let text = |key: &str| delta[key].as_str().unwrap_or_default();
                match delta["type"].as_str().unwrap_or_default() {
                    "text_delta" => {
                        add(&mut block["text"], text("text"));
                        return self.write("answer", text("text"), show);
                    }
                    "thinking_delta" => {
                        add(&mut block["thinking"], text("thinking"));
                        return self.write("thought", text("thinking"), show);
                    }
                    "signature_delta" => add(&mut block["signature"], text("signature")),
                    "input_json_delta" => add(&mut block["input"], text("partial_json")),
                    _ => {}
                }
            }
            "message_delta" => {
                self.tokens = event["usage"]["output_tokens"].as_u64().or(self.tokens);
                self.why = event["delta"]["stop_reason"].as_str().unwrap_or(&self.why).to_string();
            }
            _ => {}
        }
        true
    }

    fn finish(mut self, format: Format, stopped: bool, seconds: f64) -> Reply {
        let mut calls = Vec::new();
        // Arguments that are not whole become empty, and then the model is told what is missing.
        let read = |text: &Value| serde_json::from_str::<Map<String, Value>>(text.as_str().unwrap_or_default()).unwrap_or_default();
        let raw = if format == Format::Anthropic {
            for block in self.blocks.iter_mut().filter(|block| block["type"] == "tool_use") {
                let arguments = read(&block["input"]);
                calls.push(Call { name: block["name"].as_str().unwrap_or_default().into(), arguments: arguments.clone() });
                block["input"] = Value::Object(arguments);
            }
            json!({"role": "assistant", "content": self.blocks})
        } else {
            for call in &mut self.calls {
                let arguments = read(&call["function"]["arguments"]);
                calls.push(Call { name: call["function"]["name"].as_str().unwrap_or_default().into(), arguments: arguments.clone() });
                call["function"]["arguments"] = Value::Object(arguments).to_string().into();
            }
            self.raw.insert("role".into(), "assistant".into());
            self.raw.insert("content".into(), self.answer.as_str().into());
            self.raw.insert("tool_calls".into(), self.calls.into());
            Value::Object(self.raw)
        };
        let cut_short = matches!(self.why.as_str(), "length" | "max_tokens" | "model_context_window_exceeded");
        if stopped || cut_short {
            calls.clear();
        }
        let raw = (!calls.is_empty()).then_some(raw);
        let done = Done { tokens: self.tokens.unwrap_or(self.pieces.into()) as u32, seconds, stopped, cut_short };
        Reply { thought: self.thought, answer: self.answer, calls, raw, forgot: 0, done }
    }
}

pub async fn generate(question: Question, access: &Access, show: &Show, stop: &AtomicBool) -> Result<Reply, String> {
    let to = Connection::new(&question.provider, access)?;
    let format = to.provider.format;
    let path = if format == Format::Anthropic { "messages" } else { "chat/completions" };
    let request = client()?.post(format!("{}/{path}", to.base)).header("accept", "text/event-stream").json(&body(format, &question));

    let mut writer = Writer::default();
    let mut waiting = Box::pin(to.send(request));
    let mut response = loop {
        match tokio::time::timeout(Duration::from_millis(100), &mut waiting).await {
            Ok(response) => break response?,
            Err(_) if stop.load(Ordering::SeqCst) => return Ok(writer.finish(format, true, 0.0)),
            Err(_) => {}
        }
    };
    let (mut rest, mut first) = (Vec::new(), None);
    let mut stopped = false;
    'reply: loop {
        if stop.load(Ordering::SeqCst) {
            stopped = true;
            break;
        }
        // Looks up again and again whether the user pressed Stop.
        let Ok(part) = tokio::time::timeout(Duration::from_millis(100), response.chunk()).await else { continue };
        let Some(part) = part.map_err(|error| to.lost(error))? else { break };
        rest.extend_from_slice(&part);
        if rest.len() > LARGEST {
            return Err(format!("{} sent too much.", to.provider.name));
        }
        while let Some(end) = rest.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = rest.drain(..=end).collect();
            let line = String::from_utf8_lossy(&line);
            let Some(data) = line.trim_end().strip_prefix("data:").map(str::trim) else { continue };
            if data == "[DONE]" {
                break 'reply;
            }
            let Ok(event) = serde_json::from_str::<Value>(data) else { continue };
            if !event["error"].is_null() {
                return Err(format!("{} stopped with an error.{}", to.provider.name, to.explain(data)));
            }
            let listening = if format == Format::Anthropic { writer.claude(&event, show) } else { writer.openai(&event, show) };
            if writer.pieces > 0 {
                first.get_or_insert_with(Instant::now);
            }
            if !listening {
                stopped = true;
                break 'reply;
            }
        }
    }
    // Nothing streamed. Some servers ignore the wish and send one JSON answer.
    if writer.pieces == 0 && writer.calls.is_empty() {
        if let Ok(whole) = serde_json::from_slice::<Value>(&rest) {
            let message = &whole["choices"][0]["message"];
            writer.openai(&json!({"usage": whole["usage"], "choices": [{"delta": message, "finish_reason": whole["choices"][0]["finish_reason"]}]}), show);
        }
    }
    if matches!(writer.why.as_str(), "refusal" | "content_filter") && writer.answer.trim().is_empty() {
        return Err(format!("{} declined to answer this.", to.provider.name));
    }
    Ok(writer.finish(format, stopped, first.map_or(0.0, |start| start.elapsed().as_secs_f64())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn quiet() -> Show {
        Arc::new(|_| true)
    }

    #[test]
    fn keys_only_go_to_their_provider() {
        let access = |key: &str, address: &str| Access { key: key.into(), address: address.into() };
        assert_eq!(Connection::new("openai", &access("k", "https://bad.example")).unwrap().base, "https://api.openai.com/v1");
        assert!(Connection::new("openai", &access(" ", "")).is_err());
        assert!(Connection::new("nobody", &access("k", "")).is_err());
        for good in ["http://localhost:11434", "http://localhost:11434/v1/", "http://192.168.1.5:1234/v1", "https://ai.example.com/v1", "http://[::1]:80/v1"] {
            assert!(Connection::new("own", &access("", good)).is_ok(), "{good}");
        }
        assert_eq!(Connection::new("own", &access("", "http://localhost:11434")).unwrap().base, "http://localhost:11434/v1");
        for bad in ["", "localhost", "http://ai.example.com/v1", "ftp://localhost", "https://a@b.example", "https://b.example/?x="] {
            assert!(Connection::new("own", &access("", bad)).is_err(), "{bad}");
        }
        let to = Connection::new("openai", &access("sk-1", "")).unwrap();
        assert_eq!(to.explain(r#"{"error":{"message":"Bad key sk-1."}}"#), " It says: Bad key ….");
        assert_eq!(to.explain("<html>"), "");
    }

    #[test]
    fn lists_of_models_are_read() {
        let list = json!({"data": [
            {"id": "b", "name": "B", "context_length": 9, "supported_parameters": ["tools", "reasoning"], "pricing": {"prompt": "0", "completion": "0"}},
            {"id": "text-embedding-3"}, {"id": "a", "supported_parameters": []}, {"id": "p", "architecture": {"output_modalities": ["image"]}}, {"id": "a"},
        ]});
        let models = read_models("openrouter", &list);
        let short: Vec<_> = models.iter().map(|m| (m.id.as_str(), m.context, m.can_think_longer, m.can_use_tools, m.free)).collect();
        assert_eq!(short, [("a", 0, false, false, false), ("b", 9, true, true, true)]);
        let claude = json!({"data": [{"type": "model", "id": "claude-opus-5-6", "display_name": "Claude Opus 5.6", "max_input_tokens": 1000000,
            "capabilities": {"effort": {"supported": true, "high": {"supported": true}}, "thinking": {"types": {"adaptive": {"supported": true}}}}}]});
        let models = read_models("anthropic", &claude);
        assert_eq!((models[0].name.as_str(), models[0].context, models[0].can_think_longer, models[0].can_use_tools), ("Claude Opus 5.6", 1_000_000, true, true));
    }

    #[test]
    fn a_reply_with_a_tool_goes_back_as_it_came() {
        let show = quiet();
        let mut writer = Writer::default();
        for event in [
            json!({"choices": [{"delta": {"reasoning_content": "Hm"}}]}),
            json!({"choices": [{"delta": {"tool_calls": [{"index": 0, "id": "x1", "function": {"name": "weather_now", "arguments": "{\"city\":"}, "extra_content": {"s": 1}}]}}]}),
            json!({"choices": [{"delta": {"tool_calls": [{"index": 0, "function": {"arguments": "\"Lagos\"}"}}]}, "finish_reason": "tool_calls"}], "usage": {"completion_tokens": 12}}),
        ] {
            assert!(writer.openai(&event, &show));
        }
        let reply = writer.finish(Format::OpenAi, false, 1.0);
        assert_eq!((reply.thought.as_str(), reply.calls[0].name.as_str(), &reply.calls[0].arguments["city"]), ("Hm", "weather_now", &json!("Lagos")));
        let raw = reply.raw.unwrap();
        assert_eq!((&raw["reasoning_content"], &raw["tool_calls"][0]["extra_content"]["s"]), (&json!("Hm"), &json!(1)));
        let mut asked = Message::new("assistant", String::new());
        asked.raw = Some(raw);
        let messages = openai_messages(&[Message::new("user", "Q"), asked, Message::new("tool", "31")]);
        assert_eq!(messages[2], json!({"role": "tool", "tool_call_id": "x1", "content": "31"}));
    }

    #[test]
    fn pictures_go_in_the_form_of_the_provider() {
        let message = Message { pictures: vec!["data:image/jpeg;base64,AAA".into()], ..Message::new("user", "What is this?") };
        let text = json!({"type": "text", "text": "What is this?"});
        let openai = json!([{"role": "user", "content": [{"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,AAA"}}, text]}]);
        assert_eq!(json!(openai_messages(std::slice::from_ref(&message))), openai);
        let picture = json!({"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": "AAA"}});
        assert_eq!(json!(claude_messages(&[message]).1), json!([{"role": "user", "content": [picture, text]}]));
    }

    #[test]
    fn claude_gets_its_own_format() {
        let show = quiet();
        let mut writer = Writer::default();
        for event in [
            json!({"type": "content_block_start", "index": 0, "content_block": {"type": "thinking", "thinking": "", "signature": ""}}),
            json!({"type": "content_block_delta", "index": 0, "delta": {"type": "thinking_delta", "thinking": "Hm"}}),
            json!({"type": "content_block_delta", "index": 0, "delta": {"type": "signature_delta", "signature": "sig"}}),
            json!({"type": "content_block_start", "index": 1, "content_block": {"type": "tool_use", "id": "t1", "name": "a", "input": {}}}),
            json!({"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": "{\"n\": 1}"}}),
            json!({"type": "content_block_start", "index": 2, "content_block": {"type": "tool_use", "id": "t2", "name": "b", "input": {}}}),
            json!({"type": "message_delta", "delta": {"stop_reason": "tool_use"}, "usage": {"output_tokens": 5}}),
        ] {
            assert!(writer.claude(&event, &show));
        }
        let reply = writer.finish(Format::Anthropic, false, 1.0);
        assert_eq!((reply.calls.len(), &reply.calls[0].arguments["n"]), (2, &json!(1)));
        let mut asked = Message::new("assistant", String::new());
        asked.raw = reply.raw;
        let (system, messages) = claude_messages(&[Message::new("system", "S"), Message::new("user", "Q"), asked, Message::new("tool", "one"), Message::new("tool", "Error: two")]);
        assert_eq!((system.as_str(), messages.len()), ("S", 3));
        assert_eq!(messages[1]["content"][0], json!({"type": "thinking", "thinking": "Hm", "signature": "sig"}));
        assert_eq!(messages[1]["content"][1]["input"], json!({"n": 1}));
        assert_eq!((&messages[2]["content"][1]["tool_use_id"], &messages[2]["content"][1]["is_error"]), (&json!("t2"), &json!(true)));
    }

    /// A small server that answers every request with the same text, and remembers what it was asked.
    fn serve(answer: &'static str) -> (String, Arc<Mutex<String>>) {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", server.local_addr().unwrap());
        let asked = Arc::new(Mutex::new(String::new()));
        let saved = asked.clone();
        std::thread::spawn(move || {
            for stream in server.incoming() {
                let mut stream = stream.unwrap();
                let mut text = String::new();
                let mut part = [0; 65536];
                loop {
                    let length = stream.read(&mut part).unwrap();
                    text += &String::from_utf8_lossy(&part[..length]);
                    let Some((head, body)) = text.split_once("\r\n\r\n") else { continue };
                    let wanted = head.lines().find_map(|line| line.to_lowercase().strip_prefix("content-length: ").and_then(|n| n.parse().ok())).unwrap_or(0);
                    if body.len() >= wanted {
                        break;
                    }
                }
                *saved.lock().unwrap() = text;
                stream.write_all(answer.as_bytes()).unwrap();
            }
        });
        (address, asked)
    }

    fn ask() -> Question {
        Question { provider: "own".into(), model: "m".into(), messages: vec![Message::new("user", "Hi")], tools: vec![], think_longer: false }
    }

    #[tokio::test]
    async fn a_reply_streams_from_a_server() {
        let (address, asked) = serve("HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n: ping\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"Héllo\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\" you\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n");
        let access = Access { key: "secret".into(), address };
        let shown = Arc::new(Mutex::new(Vec::new()));
        let saved = shown.clone();
        let show: Show = Arc::new(move |event| { saved.lock().unwrap().push(event); true });
        let reply = generate(ask(), &access, &show, &AtomicBool::new(false)).await.unwrap();
        assert_eq!((reply.answer.as_str(), shown.lock().unwrap().len()), ("Héllo you", 2));
        let asked = asked.lock().unwrap().clone();
        assert!(asked.starts_with("POST /v1/chat/completions") && asked.contains("Bearer secret") && asked.contains(r#""content":"Hi""#), "{asked}");
        // Pressing Stop before the answer leads to an empty reply, not to an error.
        let reply = generate(ask(), &access, &quiet(), &AtomicBool::new(true)).await.unwrap();
        assert!(serde_json::to_value(reply).unwrap()["done"]["stopped"] == true);
    }

    #[tokio::test]
    async fn problems_are_explained() {
        for (answer, expected) in [
            ("HTTP/1.1 401 No\r\nconnection: close\r\n\r\n{\"error\":{\"message\":\"Wrong key secret\"}}", "did not accept your key. It says: Wrong key …."),
            ("HTTP/1.1 429 No\r\nconnection: close\r\n\r\n", "reached a limit"),
            ("HTTP/1.1 302 No\r\nlocation: http://127.0.0.1:1/\r\nconnection: close\r\n\r\n", "has moved"),
            ("HTTP/1.1 200 OK\r\nconnection: close\r\n\r\ndata: {\"error\":{\"message\":\"Overloaded\"}}\n\n", "stopped with an error. It says: Overloaded."),
        ] {
            let access = Access { key: "secret".into(), address: serve(answer).0 };
            let error = generate(ask(), &access, &quiet(), &AtomicBool::new(false)).await.err().unwrap();
            assert!(error.contains(expected), "{error}");
        }
    }
}
