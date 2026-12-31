//! Chats and memories, in one SQLite file on the user's device.

mod context;
mod journal;
mod learn;

pub use context::messages;
pub use journal::{Changes, Kind, News};
pub use learn::{Fact, learn};

use rusqlite::{Connection, ErrorCode, OptionalExtension, Row, params};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const VERSION: i64 = 2;
const DAY: Duration = Duration::from_secs(24 * 60 * 60);

pub type Result<T> = std::result::Result<T, String>;

fn problem(error: rusqlite::Error) -> String {
    format!("Stella's saved data could not be used: {error}")
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Chat {
    pub id: i64,
    pub title: String,
    /// Milliseconds since 1970.
    pub updated: i64,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Turn {
    pub id: i64,
    pub question: String,
    pub thought: String,
    pub answer: String,
    /// The tools that were used.
    pub steps: Value,
    /// How the reply ended. Null if it was never finished.
    pub done: Value,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Agent {
    pub id: i64,
    pub data: Value,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Memory {
    pub id: i64,
    pub text: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Learned {
    pub memory: Memory,
    /// What this memory said before.
    pub replaced: Option<String>,
}

pub struct Store {
    db: Connection,
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as i64)
}

fn title_from(question: &str) -> String {
    let words: Vec<&str> = question.split_whitespace().take(9).collect();
    let title: String = words.join(" ").chars().take(60).collect();
    if title.is_empty() { "New chat".into() } else { title }
}

/// Every word becomes a quoted string, so nothing the user types is read as search syntax.
fn search_terms(text: &str, join: &str, prefix: bool) -> String {
    let words = text.split(|c: char| !c.is_alphanumeric()).filter(|word| !word.is_empty()).take(12);
    let end = if prefix { "\"*" } else { "\"" };
    words.map(|word| format!("\"{word}{end}")).collect::<Vec<_>>().join(join)
}

fn memory(row: &Row) -> rusqlite::Result<Memory> {
    Ok(Memory { id: row.get(0)?, text: row.get(1)? })
}

/// Whether the file is broken, and not only locked or without permission.
fn is_damaged(path: &Path) -> bool {
    let read = Connection::open(path).and_then(|db| db.query_row("SELECT count(*) FROM sqlite_master", [], |row| row.get::<_, i64>(0)));
    matches!(read, Err(rusqlite::Error::SqliteFailure(error, _)) if matches!(error.code, ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt))
}

fn copy_of(path: &Path) -> PathBuf {
    path.with_extension("copy.db")
}

impl Store {
    /// If the file is damaged, the last copy takes its place. The damaged one is kept next to it.
    pub fn open(path: &Path) -> Result<Store> {
        let copy = copy_of(path);
        if path.exists() && copy.exists() && is_damaged(path) {
            let moved = |error: std::io::Error| format!("Stella's saved data is damaged, and the copy could not be used: {error}");
            for ending in ["db-wal", "db-shm"] {
                let _ = std::fs::remove_file(path.with_extension(ending));
            }
            std::fs::rename(path, path.with_extension("damaged.db")).map_err(moved)?;
            std::fs::copy(&copy, path).map_err(moved)?;
        }
        Store::set_up(Connection::open(path).map_err(problem)?)
    }

    /// Makes a copy for the day that the file is damaged, unless there is one from today.
    pub fn copy(path: &Path) -> Result<()> {
        let copy = copy_of(path);
        let fresh = copy.metadata().and_then(|about| about.modified()).is_ok_and(|time| time.elapsed().is_ok_and(|age| age < DAY));
        if fresh {
            return Ok(());
        }
        let new = path.with_extension("new.db");
        let _ = std::fs::remove_file(&new);
        let db = Connection::open(path).map_err(problem)?;
        db.execute("VACUUM INTO ?1", [new.to_string_lossy()]).map_err(problem)?;
        std::fs::rename(new, copy).map_err(|error| format!("The copy of your chats could not be saved: {error}"))
    }

    /// What the user deletes must not live on in the copy. The next start makes a new one.
    fn drop_copy(&self) {
        if let Some(path) = self.db.path().filter(|path| !path.is_empty()) {
            let _ = std::fs::remove_file(copy_of(Path::new(path)));
        }
    }

    pub fn in_memory() -> Result<Store> {
        Store::set_up(Connection::open_in_memory().map_err(problem)?)
    }

    fn set_up(mut db: Connection) -> Result<Store> {
        db.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;").map_err(problem)?;
        let work = db.transaction().map_err(problem)?;
        let version: i64 = work.query_row("PRAGMA user_version", [], |row| row.get(0)).map_err(problem)?;
        if version > VERSION {
            return Err("Your chats were saved by a newer version of Stella. Update Stella to open them.".into());
        }
        if version == 0 {
            work.execute_batch(include_str!("schema.sql")).map_err(problem)?;
        }
        if version < 2 {
            work.execute_batch(include_str!("journal.sql")).map_err(problem)?;
        }
        work.commit().map_err(problem)?;
        Ok(Store { db })
    }

    fn list<T>(&self, sql: &str, values: impl rusqlite::Params, read: impl FnMut(&Row) -> rusqlite::Result<T>) -> Result<Vec<T>> {
        let mut statement = self.db.prepare(sql).map_err(problem)?;
        let rows = statement.query_map(values, read).map_err(problem)?;
        rows.collect::<rusqlite::Result<Vec<T>>>().map_err(problem)
    }

    /// The newest chats, or those that contain every word of `search`.
    pub fn chats(&self, search: &str) -> Result<Vec<Chat>> {
        let read = |row: &Row| Ok(Chat { id: row.get(0)?, title: row.get(1)?, updated: row.get(2)? });
        let terms = search_terms(search, " ", true);
        if terms.is_empty() {
            return self.list("SELECT id, title, updated FROM chats ORDER BY updated DESC, id DESC LIMIT 500", [], read);
        }
        self.list(
            "SELECT id, title, updated FROM chats
             WHERE instr(lower(title), lower(?2)) > 0
                OR id IN (SELECT chat FROM turns WHERE id IN (SELECT rowid FROM turns_text WHERE turns_text MATCH ?1))
             ORDER BY updated DESC, id DESC LIMIT 100",
            params![terms, search.trim()],
            read,
        )
    }

    pub fn new_chat(&self, question: &str) -> Result<Chat> {
        let (title, updated) = (title_from(question), now());
        self.whole(|| {
            self.db.execute("INSERT INTO chats (title, updated) VALUES (?1, ?2)", params![title, updated]).map_err(problem)?;
            let id = self.db.last_insert_rowid();
            self.changed(Kind::Chat, id, None)?;
            Ok(Chat { id, title: title.clone(), updated })
        })
    }

    pub fn rename_chat(&self, id: i64, title: &str) -> Result<()> {
        let title = title.trim();
        if title.is_empty() {
            return Err("A chat needs a name.".into());
        }
        self.whole(|| {
            let found = self.db.execute("UPDATE chats SET title = ?2 WHERE id = ?1", params![id, title]).map_err(problem)?;
            if found > 0 { self.changed(Kind::Chat, id, None) } else { Ok(()) }
        })
    }

    pub fn delete_chat(&self, id: i64) -> Result<()> {
        self.drop_copy();
        self.whole(|| {
            self.forget_turns(id)?;
            self.removed(Kind::Chat, id)?;
            self.db.execute("DELETE FROM chats WHERE id = ?1", [id]).map_err(problem)?;
            Ok(())
        })
    }

    pub fn turns(&self, chat: i64) -> Result<Vec<Turn>> {
        self.list("SELECT id, question, thought, answer, steps, done FROM turns WHERE chat = ?1 ORDER BY asked, id", [chat], |row| {
            let steps: String = row.get(4)?;
            let done: Option<String> = row.get(5)?;
            Ok(Turn {
                id: row.get(0)?,
                question: row.get(1)?,
                thought: row.get(2)?,
                answer: row.get(3)?,
                steps: serde_json::from_str(&steps).unwrap_or_default(),
                done: done.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default(),
            })
        })
    }

    /// Saves a question before its reply is written, so that it isn't lost if the app closes.
    pub fn ask(&self, chat: i64, question: &str) -> Result<i64> {
        self.whole(|| {
            let asked = now();
            self.db.execute("INSERT INTO turns (chat, question, asked) VALUES (?1, ?2, ?3)", params![chat, question, asked]).map_err(problem)?;
            let turn = self.db.last_insert_rowid();
            self.db.execute("UPDATE chats SET updated = ?2 WHERE id = ?1", params![chat, asked]).map_err(problem)?;
            self.changed(Kind::Turn, turn, None)?;
            Ok(turn)
        })
    }

    pub fn answer(&self, turn: i64, thought: &str, answer: &str, steps: &Value, done: &Value) -> Result<()> {
        self.whole(|| {
            let found = self
                .db
                .execute(
                    "UPDATE turns SET thought = ?2, answer = ?3, steps = ?4, done = ?5 WHERE id = ?1",
                    params![turn, thought, answer, steps.to_string(), done.to_string()],
                )
                .map_err(problem)?;
            // The chat may have been deleted while the reply was written.
            if found > 0 { self.changed(Kind::Turn, turn, None) } else { Ok(()) }
        })
    }

    /// The newest first.
    pub fn agents(&self) -> Result<Vec<Agent>> {
        self.list("SELECT id, data FROM agents ORDER BY id DESC", [], |row| {
            let data: String = row.get(1)?;
            Ok(Agent { id: row.get(0)?, data: serde_json::from_str(&data).unwrap_or_default() })
        })
    }

    /// Without an id, this adds an agent. Returns its id.
    pub fn save_agent(&self, id: Option<i64>, data: &Value) -> Result<i64> {
        let data = data.to_string();
        if let Some(id) = id {
            self.db.execute("UPDATE agents SET data = ?2 WHERE id = ?1", params![id, data]).map_err(problem)?;
            return Ok(id);
        }
        self.db.execute("INSERT INTO agents (data) VALUES (?1)", [data]).map_err(problem)?;
        Ok(self.db.last_insert_rowid())
    }

    pub fn delete_agent(&self, id: i64) -> Result<()> {
        self.db.execute("DELETE FROM agents WHERE id = ?1", [id]).map_err(problem)?;
        Ok(())
    }

    pub fn setting(&self, scope: &str, key: &str) -> Result<Option<Value>> {
        let found = self.db.query_row("SELECT value FROM settings WHERE scope = ?1 AND key = ?2", [scope, key], |row| row.get::<_, String>(0));
        Ok(found.optional().map_err(problem)?.and_then(|text| serde_json::from_str(&text).ok()))
    }

    pub fn settings(&self, scope: &str) -> Result<Vec<(String, Value)>> {
        self.list("SELECT key, value FROM settings WHERE scope = ?1 ORDER BY key", [scope], |row| {
            let value: String = row.get(1)?;
            Ok((row.get(0)?, serde_json::from_str(&value).unwrap_or_default()))
        })
    }

    /// Without a value, this removes the setting.
    pub fn set_setting(&self, scope: &str, key: &str, value: Option<&Value>) -> Result<()> {
        match value {
            Some(value) => self.db.execute(
                "INSERT INTO settings (scope, key, value) VALUES (?1, ?2, ?3) ON CONFLICT (scope, key) DO UPDATE SET value = excluded.value",
                params![scope, key, value.to_string()],
            ),
            None => self.db.execute("DELETE FROM settings WHERE scope = ?1 AND key = ?2", [scope, key]),
        }
        .map_err(problem)?;
        Ok(())
    }

    /// Facts with a topic come first, then the newest.
    pub fn memories(&self) -> Result<Vec<Memory>> {
        self.list("SELECT id, text FROM memories ORDER BY topic IS NULL, updated DESC, id DESC", [], memory)
    }

    pub fn find_memories(&self, about: &str, limit: usize) -> Result<Vec<Memory>> {
        let terms = search_terms(about, " OR ", false);
        if terms.is_empty() {
            return Ok(Vec::new());
        }
        self.list(
            "SELECT m.id, m.text FROM memories_text t JOIN memories m ON m.id = t.rowid
             WHERE memories_text MATCH ?1 ORDER BY bm25(memories_text) LIMIT ?2",
            params![terms, limit as i64],
            memory,
        )
    }

    /// None if Stella knew this already.
    pub fn remember(&self, fact: &Fact) -> Result<Option<Learned>> {
        let text = fact.text.trim();
        if text.is_empty() {
            return Err("There is nothing to remember.".into());
        }
        let known = self.db.query_row("SELECT 1 FROM memories WHERE text = ?1", [text], |_| Ok(())).optional().map_err(problem)?;
        if known.is_some() {
            return Ok(None);
        }
        let old = self.db.query_row("SELECT id, text FROM memories WHERE topic = ?1", [&fact.topic], memory).optional().map_err(problem)?;
        if let Some(old) = old {
            self.edit_memory(old.id, text)?;
            return Ok(Some(Learned { memory: Memory { id: old.id, text: text.into() }, replaced: Some(old.text) }));
        }
        self.whole(|| {
            self.db
                .execute("INSERT INTO memories (topic, text, updated) VALUES (?1, ?2, ?3)", params![fact.topic, text, now()])
                .map_err(problem)?;
            let id = self.db.last_insert_rowid();
            self.changed(Kind::Memory, id, fact.topic.as_deref())?;
            Ok(Some(Learned { memory: Memory { id, text: text.into() }, replaced: None }))
        })
    }

    pub fn edit_memory(&self, id: i64, text: &str) -> Result<()> {
        let text = text.trim();
        if text.is_empty() {
            return Err("A memory can't be empty. Use Forget to remove it.".into());
        }
        self.whole(|| {
            let found = self.db.execute("UPDATE memories SET text = ?2, updated = ?3 WHERE id = ?1", params![id, text, now()]).map_err(problem)?;
            if found > 0 { self.changed(Kind::Memory, id, None) } else { Ok(()) }
        })
    }

    pub fn forget(&self, id: i64) -> Result<()> {
        self.drop_copy();
        self.whole(|| {
            self.removed(Kind::Memory, id)?;
            self.db.execute("DELETE FROM memories WHERE id = ?1", [id]).map_err(problem)?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_damaged_file_is_replaced_by_its_copy() {
        let folder = std::env::temp_dir().join(format!("stella-copy-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("stella.db");
        let store = Store::open(&path).unwrap();
        store.new_chat("Tea").unwrap();
        Store::copy(&path).unwrap();
        store.new_chat("Later").unwrap();
        drop(store);
        std::fs::write(&path, "x".repeat(20_000)).unwrap();
        let store = Store::open(&path).unwrap();
        let chats = store.chats("").unwrap();
        assert_eq!(chats.iter().map(|chat| chat.title.as_str()).collect::<Vec<_>>(), ["Tea"]);
        assert!(folder.join("stella.damaged.db").exists());
        // A deleted chat is not kept in the copy.
        store.delete_chat(chats[0].id).unwrap();
        assert!(!folder.join("stella.copy.db").exists());
        drop(store);
        std::fs::remove_dir_all(folder).unwrap();
    }
    use serde_json::json;

    fn fact(topic: Option<&str>, text: &str) -> Fact {
        Fact { topic: topic.map(String::from), text: text.into() }
    }

    #[test]
    fn chats_survive_a_restart_and_can_be_searched() {
        let path = std::env::temp_dir().join(format!("stella-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let store = Store::open(&path).unwrap();
            let chat = store.new_chat("  What is the\ncapital of France?  ").unwrap();
            assert_eq!(chat.title, "What is the capital of France?");
            let turn = store.ask(chat.id, "What is the capital of France?").unwrap();
            store.answer(turn, "hm", "Paris, la Ville Lumière.", &json!([{"tool": "x"}]), &json!({"tokens": 5})).unwrap();
            let other = store.new_chat("Recipes").unwrap();
            store.ask(other.id, "How do I bake bread?").unwrap();
        }
        let store = Store::open(&path).unwrap();
        assert_eq!(store.chats("").unwrap().len(), 2);
        let titles = |search: &str| store.chats(search).unwrap().into_iter().map(|chat| chat.title).collect::<Vec<_>>();
        assert_eq!(titles("lumiere"), ["What is the capital of France?"]);
        assert_eq!(titles("bak"), ["Recipes"]);
        assert_eq!(titles("recip"), ["Recipes"]);
        assert!(titles("bread paris").is_empty());
        // Search syntax and quotes are only text.
        assert!(titles("\"bread\" NOT (x* OR").is_empty());

        let chat = store.chats("france").unwrap().remove(0);
        let turns = store.turns(chat.id).unwrap();
        assert_eq!((turns[0].thought.as_str(), &turns[0].done["tokens"]), ("hm", &json!(5)));
        assert_eq!(turns[0].steps[0]["tool"], "x");
        store.rename_chat(chat.id, "Geography").unwrap();
        assert_eq!(titles("geog"), ["Geography"]);
        store.delete_chat(chat.id).unwrap();
        assert!(store.turns(chat.id).unwrap().is_empty());
        assert!(titles("paris").is_empty());
        drop(store);
        for end in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{end}", path.display()));
        }
    }

    #[test]
    fn a_question_without_an_answer_is_kept() {
        let store = Store::in_memory().unwrap();
        let chat = store.new_chat("Hi").unwrap();
        store.ask(chat.id, "Hi").unwrap();
        let turns = store.turns(chat.id).unwrap();
        assert_eq!((turns[0].question.as_str(), turns[0].answer.as_str(), turns[0].done.is_null()), ("Hi", "", true));
    }

    #[test]
    fn agents_are_saved() {
        let store = Store::in_memory().unwrap();
        let id = store.save_agent(None, &json!({"goal": "a"})).unwrap();
        assert_eq!(store.save_agent(Some(id), &json!({"goal": "b"})).unwrap(), id);
        assert_eq!(store.agents().unwrap(), [Agent { id, data: json!({"goal": "b"}) }]);
        store.delete_agent(id).unwrap();
        assert!(store.agents().unwrap().is_empty());
    }

    #[test]
    fn settings_belong_to_their_scope() {
        let store = Store::in_memory().unwrap();
        store.set_setting("habits", "list", Some(&json!(["a"]))).unwrap();
        store.set_setting("habits", "list", Some(&json!(["a", "b"]))).unwrap();
        assert_eq!(store.setting("habits", "list").unwrap(), Some(json!(["a", "b"])));
        assert_eq!(store.setting("tasks", "list").unwrap(), None);
        assert_eq!(store.settings("habits").unwrap(), [("list".to_string(), json!(["a", "b"]))]);
        store.set_setting("habits", "list", None).unwrap();
        assert!(store.settings("habits").unwrap().is_empty());
    }

    #[test]
    fn a_new_fact_replaces_the_old_one_on_the_same_topic() {
        let store = Store::in_memory().unwrap();
        let first = store.remember(&fact(Some("city"), "I live in Lagos")).unwrap().unwrap();
        assert_eq!(first.replaced, None);
        assert_eq!(store.remember(&fact(Some("city"), "I live in Lagos")).unwrap(), None);
        let second = store.remember(&fact(Some("city"), "I live in Abuja")).unwrap().unwrap();
        assert_eq!(second.replaced.as_deref(), Some("I live in Lagos"));
        store.remember(&fact(None, "I am allergic to peanuts")).unwrap();
        store.remember(&fact(None, "My sister is called Ngozi")).unwrap();
        assert_eq!(store.memories().unwrap().len(), 3);
        assert_eq!(store.find_memories("Which peanut snacks?", 5).unwrap()[0].text, "I am allergic to peanuts");
        store.forget(second.memory.id).unwrap();
        assert!(store.find_memories("Lagos Abuja", 5).unwrap().is_empty());
        assert!(store.remember(&fact(None, "  ")).is_err());
    }
}
