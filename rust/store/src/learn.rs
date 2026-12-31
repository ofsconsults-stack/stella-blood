//! Notices facts that the user clearly states about themselves. It keeps their own words and prefers
//! to miss a fact over saving nonsense: "I'm tired" is not a memory.

#[derive(Debug, PartialEq)]
pub struct Fact {
    /// Facts on the same topic replace each other.
    pub topic: Option<String>,
    pub text: String,
}

const MAX_CHARS: usize = 300;

/// The rest of `text` if it starts with `start`, whatever the case.
fn after<'a>(text: &'a str, start: &str) -> Option<&'a str> {
    let head = text.get(..start.len())?;
    head.eq_ignore_ascii_case(start).then(|| text[start.len()..].trim_start())
}

/// Sentences end at a full stop, question mark or exclamation mark before a space.
fn sentences(line: &str) -> Vec<&str> {
    let mut found = Vec::new();
    let mut start = 0;
    let mut previous = ' ';
    for (at, c) in line.char_indices() {
        if c.is_whitespace() && matches!(previous, '.' | '!' | '?') {
            found.push(line[start..at].trim());
            start = at;
        }
        previous = c;
    }
    found.push(line[start..].trim());
    found.retain(|sentence| !sentence.is_empty());
    found
}

fn without_greeting(mut text: &str) -> &str {
    const GREETINGS: [&str; 8] = ["hey stella", "hi stella", "stella", "hello", "please ", "hey ", "hi ", "also "];
    loop {
        text = text.trim_start_matches([',', '!', ' ', '.', '-']);
        match GREETINGS.iter().find_map(|greeting| after(text, greeting)) {
            // "Hellothere" is not a greeting, and neither is "Stella's".
            Some(rest) if rest.is_empty() || !rest.starts_with(['\'', '’']) => text = rest,
            _ => return text,
        }
    }
}

fn fact_in(sentence: &str) -> Option<Fact> {
    if sentence.ends_with('?') {
        return None;
    }
    let text = sentence.trim_end_matches(['.', '!']).trim();
    let words = |rest: &str| rest.split_whitespace().count();
    let named = |rest: &str| rest.chars().next().is_some_and(char::is_uppercase);
    let fact = |topic: String| Some(Fact { topic: Some(topic), text: text.to_string() });

    if let Some(name) = after(text, "my name is ") {
        return if (1..=5).contains(&words(name)) { fact("name".into()) } else { None };
    }
    if let Some(name) = after(text, "call me ") {
        // "Call me Ada", not "call me later".
        return if named(name) && words(name) <= 3 { fact("name".into()) } else { None };
    }
    if let Some(place) = after(text, "i live in ") {
        return if (1..=6).contains(&words(place)) && named(place) { fact("city".into()) } else { None };
    }
    if let Some(rest) = after(text, "my favourite ").or_else(|| after(text, "my favorite ")) {
        let (thing, value) = rest.split_once(" is ").or_else(|| rest.split_once(" are "))?;
        return if words(thing) <= 4 && !value.trim().is_empty() { fact(format!("favourite {}", thing.to_lowercase())) } else { None };
    }
    if let Some(rest) = after(text, "i prefer ") {
        return if words(rest) >= 1 { Some(Fact { topic: None, text: text.to_string() }) } else { None };
    }
    None
}

/// "Remember that ..." saves whatever follows on that line.
fn asked_to_remember(line: &str) -> Option<Fact> {
    let rest = after(line, "remember ").or_else(|| after(line, "remember: "))?;
    if line.trim_end().ends_with('?') {
        return None;
    }
    // "Remember when we ..." is a question or a story.
    const STORIES: [&str; 7] = ["when ", "how ", "me ", "the time ", "what ", "why ", "if "];
    if STORIES.iter().any(|start| after(rest, start).is_some()) {
        return None;
    }
    let text = if after(rest, "to ").is_some() { line } else { after(rest, "that ").unwrap_or(rest) };
    let text = text.trim().trim_end_matches('.');
    // A fact with a known topic still replaces the old one.
    fact_in(text).or_else(|| (!text.is_empty()).then(|| Fact { topic: None, text: text.to_string() }))
}

pub fn learn(message: &str) -> Vec<Fact> {
    let mut facts = Vec::new();
    for line in message.lines() {
        let line = without_greeting(line.trim());
        if let Some(fact) = asked_to_remember(line) {
            facts.push(fact);
        } else {
            facts.extend(sentences(line).into_iter().filter_map(|sentence| fact_in(without_greeting(sentence))));
        }
    }
    facts.retain(|fact| fact.text.chars().count() <= MAX_CHARS);
    facts
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(message: &str) -> Vec<(Option<String>, String)> {
        learn(message).into_iter().map(|fact| (fact.topic, fact.text)).collect()
    }

    fn one(topic: Option<&str>, text: &str) -> Vec<(Option<String>, String)> {
        vec![(topic.map(String::from), text.into())]
    }

    #[test]
    fn clear_facts_are_kept_in_the_users_words() {
        assert_eq!(found("Hi Stella, my name is Zoë Okafor. What can you do?"), one(Some("name"), "my name is Zoë Okafor"));
        assert_eq!(found("I live in New York."), one(Some("city"), "I live in New York"));
        assert_eq!(found("My favorite colour is green!"), one(Some("favourite colour"), "My favorite colour is green"));
        assert_eq!(found("I prefer short answers"), one(None, "I prefer short answers"));
        assert_eq!(found("Please remember that my rent is 3.50 a day. It is due on Monday."), one(None, "my rent is 3.50 a day. It is due on Monday"));
        assert_eq!(found("Remember to always answer in French."), one(None, "Remember to always answer in French"));
        assert_eq!(found("remember my name is Ada"), one(Some("name"), "my name is Ada"));
        assert_eq!(found("Call me Ada.\nI live in Lagos.").len(), 2);
    }

    #[test]
    fn everything_else_is_left_alone() {
        for message in [
            "I'm tired", "call me later", "Do you remember my name?", "Remember when we met?", "Remember when we met",
            "I live in fear of spiders", "What is my favourite colour?", "", "é", "Stella's star is nice",
            "my name is", "He said my name is wrong and that I should go and change it",
        ] {
            assert!(found(message).is_empty(), "{message}");
        }
        assert!(found(&format!("remember that {}", "x".repeat(400))).is_empty());
    }
}
