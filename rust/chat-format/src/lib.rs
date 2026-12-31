//! Turns a chat into the text that the model expects, and its reply back into thoughts and answer.

use minijinja::syntax::SyntaxConfig;
use minijinja::{Environment, Error, ErrorKind, Value, context};
use serde::Deserialize;

#[derive(Clone, Deserialize)]
pub struct Message {
    pub role: String,
    pub content: String,
    /// Some templates refuse an earlier reply that doesn't say what the model was thinking.
    #[serde(default)]
    pub reasoning_content: String,
}

const CHATML: &str = r"{% for m in messages %}{{ '<|im_start|>' + m.role + '\n' + m.content + '<|im_end|>\n' }}{% endfor %}{{ '<|im_start|>assistant\n' }}";

/// Ends of a turn, for models that don't mark them as the end of the text.
pub const STOPS: [&str; 7] =
    ["<|ifm|im_end|>", "<|im_end|>", "<|eot_id|>", "<end_of_turn>", "<|end|>", "<|endoftext|>", "<|end_of_text|>"];

pub fn supports_effort(template: &str) -> bool {
    template.contains("reasoning_effort")
}

pub fn render(template: &str, bos: &str, messages: &[Message], think_longer: bool) -> Result<String, String> {
    // `generation` only marks text for training. It is not part of standard Jinja.
    let source = if template.is_empty() { CHATML.to_string() } else { without_generation_tags(template) };
    let mut env = Environment::new();
    let syntax = SyntaxConfig::builder().trim_blocks(true).lstrip_blocks(true).build();
    env.set_syntax(syntax.map_err(|error| error.to_string())?);
    env.set_unknown_method_callback(minijinja_contrib::pycompat::unknown_method_callback);
    env.add_function("raise_exception", |message: String| -> Result<String, Error> {
        Err(Error::new(ErrorKind::InvalidOperation, message))
    });
    let messages: Vec<Value> = messages
        .iter()
        .map(|m| context! { role => m.role.as_str(), content => m.content.as_str(), reasoning_content => m.reasoning_content.as_str() })
        .collect();
    let result = env.render_str(
        &source,
        context! {
            messages,
            bos_token => bos,
            eos_token => "",
            add_generation_prompt => true,
            enable_thinking => think_longer,
            reasoning_effort => if think_longer { "high" } else { "low" },
        },
    );
    result.map_err(|error| format!("The model's chat format could not be used: {error:#}"))
}

fn without_generation_tags(template: &str) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(start) = rest.find("{%") {
        let Some(end) = rest[start..].find("%}").map(|i| start + i + 2) else { break };
        let tag = &rest[start..end];
        let name = tag[2..tag.len() - 2].trim_matches(|c: char| c == '-' || c == '+' || c.is_whitespace());
        out.push_str(&rest[..start]);
        match name {
            "generation" => out.push_str(&tag.replace("generation", "if true")),
            "endgeneration" => out.push_str(&tag.replace("endgeneration", "endif")),
            _ => out.push_str(tag),
        }
        rest = &rest[end..];
    }
    out + rest
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Part {
    Thought,
    Answer,
}

const THINK_TAGS: [&str; 4] = ["ifm|think", "ifm|think_fast", "ifm|think_faster", "think"];

/// Splits a reply that starts with `<think>...</think>` while it is being written.
pub struct Splitter {
    close: Option<String>,
    /// False until the first visible text, which is where an opening tag may be.
    started: bool,
    held: String,
}

impl Splitter {
    /// Many templates open the thoughts themselves, at the end of the prompt.
    pub fn new(prompt: &str) -> Splitter {
        let open = THINK_TAGS.iter().find(|tag| prompt.trim_end().ends_with(&format!("<{tag}>")));
        Splitter { close: open.map(|tag| format!("</{tag}>")), started: open.is_some(), held: String::new() }
    }

    pub fn push(&mut self, text: &str, mut show: impl FnMut(Part, &str)) {
        self.held.push_str(text);
        if !self.started {
            let start = self.held.trim_start();
            if start.is_empty() {
                return;
            }
            if let Some(tag) = THINK_TAGS.iter().find(|tag| start.starts_with(&format!("<{tag}>"))) {
                self.close = Some(format!("</{tag}>"));
                self.held = start[tag.len() + 2..].to_string();
            } else if THINK_TAGS.iter().any(|tag| format!("<{tag}>").starts_with(start)) {
                return;
            }
            self.started = true;
        }
        if let Some(close) = &self.close {
            if let Some(at) = self.held.find(close.as_str()) {
                if at > 0 {
                    show(Part::Thought, &self.held[..at]);
                }
                self.held = self.held[at + close.len()..].to_string();
                self.close = None;
            } else {
                let keep = partial_end(&self.held, close);
                let ready = self.held.len() - keep;
                if ready > 0 {
                    show(Part::Thought, &self.held[..ready]);
                    self.held.drain(..ready);
                }
                return;
            }
        }
        if !self.held.is_empty() {
            show(Part::Answer, &self.held);
            self.held.clear();
        }
    }

    pub fn finish(&mut self, mut show: impl FnMut(Part, &str)) {
        if !self.held.trim().is_empty() {
            show(if self.close.is_some() { Part::Thought } else { Part::Answer }, &self.held);
        }
        self.held.clear();
    }
}

/// How many bytes at the end of `text` could be the start of `tag`.
fn partial_end(text: &str, tag: &str) -> usize {
    (1..tag.len()).rev().find(|&n| text.ends_with(&tag[..n])).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(role: &str, content: &str) -> Message {
        Message { role: role.into(), content: content.into(), reasoning_content: String::new() }
    }

    #[test]
    fn k2_template() {
        let template = include_str!("../tests/k2-horizon.jinja");
        let chat = [message("system", "S"), message("user", "Hi"), message("assistant", "Yo"), message("user", "Bye")];
        let prompt = render(template, "<|begin_of_text|>", &chat, false).unwrap();
        assert!(prompt.starts_with("<|begin_of_text|><|ifm|im_start|>system\nS<|ifm|im_end|>"), "{prompt}");
        assert!(prompt.contains("</ifm|think>\nYo<|ifm|im_end|>"), "{prompt}");
        assert!(prompt.ends_with("<|ifm|im_start|>assistant\n<ifm|think_faster>\n"), "{prompt}");
        assert!(render(template, "", &chat, true).unwrap().ends_with("<ifm|think>\n"));
        assert!(supports_effort(template));
    }

    #[test]
    fn models_without_a_template_get_chatml() {
        let prompt = render("", "", &[message("user", "Hi")], false).unwrap();
        assert_eq!(prompt, "<|im_start|>user\nHi<|im_end|>\n<|im_start|>assistant\n");
    }

    fn split(prompt: &str, reply: &str, size: usize) -> (String, String) {
        let mut splitter = Splitter::new(prompt);
        let (mut thought, mut answer) = (String::new(), String::new());
        let mut add = |part, text: &str| if part == Part::Thought { thought.push_str(text) } else { answer.push_str(text) };
        let chars: Vec<char> = reply.chars().collect();
        for piece in chars.chunks(size) {
            splitter.push(&piece.iter().collect::<String>(), &mut add);
        }
        splitter.finish(&mut add);
        (thought, answer)
    }

    #[test]
    fn thoughts_are_split_from_the_answer_however_the_text_arrives() {
        for size in 1..12 {
            let both = |a: &str, b: &str| (a.to_string(), b.to_string());
            assert_eq!(split("x<ifm|think>\n", "hm é </i</ifm|think>Yes", size), both("hm é </i", "Yes"));
            assert_eq!(split("x", "\n<think>hm</think>Yes", size), both("hm", "Yes"));
            assert_eq!(split("x", "a < b <think>", size), both("", "a < b <think>"));
            assert_eq!(split("x<think>", "never done", size), both("never done", ""));
            assert_eq!(split("x", "<thing", size), both("", "<thing"));
        }
    }
}
