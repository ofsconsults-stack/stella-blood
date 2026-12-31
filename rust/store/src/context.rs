//! Builds what the model reads: who Stella is, what it remembers, and the chat so far.

use crate::{Memory, Result, Store};
use chat_format::Message;

const PERSONA: &str = "You are Stella, a friendly personal assistant that runs on the user's own device. Answer briefly and clearly. If you don't know something, say so.";

/// A model on a small device reads slowly, so only so much is always included.
const ALWAYS_CHARS: usize = 900;
const EXTRA: usize = 5;

fn message(role: &str, content: String) -> Message {
    Message { role: role.into(), content, reasoning_content: String::new() }
}

fn quote(memories: &[&Memory]) -> String {
    memories.iter().map(|memory| format!("\n- The user said: \"{}\"", memory.text)).collect()
}

/// `chat` is None for a new chat.
pub fn messages(store: &Store, chat: Option<i64>, question: &str) -> Result<Vec<Message>> {
    let memories = store.memories()?;
    let mut room = ALWAYS_CHARS;
    let (always, others): (Vec<&Memory>, Vec<&Memory>) = memories.iter().partition(|memory| {
        let fits = memory.text.len() <= room;
        if fits {
            room -= memory.text.len();
        }
        fits
    });
    // The system message must stay the same from one question to the next, because the engine only
    // reads again from the first change. So memories picked for this question go with the question.
    let mut system = PERSONA.to_string();
    if !always.is_empty() {
        system += &format!("\n\nWhat you remember about the user:{}", quote(&always));
    }
    let mut all = vec![message("system", system)];
    if let Some(chat) = chat {
        // Every question that is sent needs an answer, so failed ones are left out.
        for turn in store.turns(chat)?.into_iter().filter(|turn| !turn.answer.trim().is_empty()) {
            all.push(message("user", turn.question));
            all.push(message("assistant", turn.answer.trim().to_string()));
        }
    }
    let mut picked: Vec<&Memory> = Vec::new();
    if !others.is_empty() {
        for hit in store.find_memories(question, EXTRA * 3)? {
            picked.extend(others.iter().find(|memory| memory.id == hit.id));
        }
        picked.truncate(EXTRA);
    }
    let question = if picked.is_empty() {
        question.to_string()
    } else {
        format!("{question}\n\n(You also remember this about the user:{})", quote(&picked))
    };
    all.push(message("user", question));
    Ok(all)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Fact;

    #[test]
    fn unanswered_questions_are_left_out() {
        let store = Store::in_memory().unwrap();
        let chat = store.new_chat("a").unwrap().id;
        store.ask(chat, "lost").unwrap();
        let turn = store.ask(chat, "kept").unwrap();
        store.answer(turn, "", " yes ", &1).unwrap();
        let all = messages(&store, Some(chat), "next").unwrap();
        let shown: Vec<_> = all.iter().skip(1).map(|m| (m.role.as_str(), m.content.as_str())).collect();
        assert_eq!(shown, [("user", "kept"), ("assistant", "yes"), ("user", "next")]);
    }

    #[test]
    fn when_there_are_many_memories_the_matching_ones_go_with_the_question() {
        let store = Store::in_memory().unwrap();
        store.remember(&Fact { topic: None, text: "My dentist is Dr. Eze".into() }).unwrap();
        for i in 0..60 {
            store.remember(&Fact { topic: None, text: format!("Unrelated note number {i} about nothing") }).unwrap();
        }
        store.remember(&Fact { topic: Some("name".into()), text: "My name is Ada".into() }).unwrap();
        let first = messages(&store, None, "Who is my dentist?").unwrap();
        let second = messages(&store, None, "Tell me a joke").unwrap();
        assert!(first[0].content.contains("My name is Ada") && !first[0].content.contains("Dr. Eze"));
        assert!(first[1].content.contains("Dr. Eze"));
        assert_eq!(first[0].content, second[0].content);
        assert!(!second[1].content.contains("Dr. Eze"));
    }
}
