//! Keeps the versions of memories and chats, and exchanges them with linked devices. The newest change wins, on every
//! device and in whatever order changes arrive. A deletion is a change like any other, so an old copy can't bring a
//! record back.

use crate::{Result, Store, problem};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// A stamp is the time in milliseconds times this, plus a counter. So it always rises, even if the clock is set back.
const COUNTER: i64 = 65_536;
/// A stamp from further ahead means that the other device's clock is wrong. Its changes would win for ever.
const MAX_AHEAD_MS: i64 = 300_000;
const MOST_RECORDS: i64 = 500;
const MOST_BYTES: usize = 4_000_000;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Memory = 1,
    Chat = 2,
    Turn = 3,
}

impl Kind {
    fn from(number: i64) -> Kind {
        match number {
            1 => Kind::Memory,
            2 => Kind::Chat,
            _ => Kind::Turn,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Record {
    pub kind: Kind,
    uid: String,
    stamp: i64,
    device: i64,
    /// Null if it was deleted.
    data: Value,
}

/// Part of what changed on a device.
#[derive(Serialize, Deserialize, Debug)]
pub struct Changes {
    pub records: Vec<Record>,
    /// Where the next part starts.
    pub next: i64,
    pub more: bool,
}

/// What came in with `apply`.
#[derive(Serialize, Clone, Copy, Default, Debug, PartialEq)]
pub struct News {
    pub memories: bool,
    pub chats: bool,
}

struct Known {
    local: Option<i64>,
    stamp: i64,
    device: i64,
}

impl Store {
    /// Does all of `work` or nothing.
    pub(crate) fn whole<T>(&self, work: impl FnOnce() -> Result<T>) -> Result<T> {
        let change = self.db.unchecked_transaction().map_err(problem)?;
        let result = work()?;
        change.commit().map_err(problem)?;
        Ok(result)
    }

    fn stamp(&self) -> Result<i64> {
        let last: i64 = self.db.query_row("SELECT coalesce(max(stamp), 0) FROM records", [], |row| row.get(0)).map_err(problem)?;
        Ok((crate::now() * COUNTER).max(last + 1))
    }

    fn put(&self, kind: Kind, uid: &str, local: Option<i64>, stamp: i64, device: i64) -> Result<()> {
        self.db
            .execute(
                "INSERT INTO records VALUES (?1, ?2, ?3, ?4, ?5, (SELECT coalesce(max(seq), 0) + 1 FROM records))
                 ON CONFLICT (kind, uid) DO UPDATE SET local = excluded.local, stamp = excluded.stamp, device = excluded.device, seq = excluded.seq",
                params![kind as i64, uid, local, stamp, device],
            )
            .map_err(problem)?;
        Ok(())
    }

    fn own_number(&self) -> Result<i64> {
        Ok(self.setting("link", "number")?.and_then(|number| number.as_i64()).unwrap_or(0))
    }

    fn uid(&self, kind: Kind, local: i64) -> Result<Option<String>> {
        let found = self.db.query_row("SELECT uid FROM records WHERE kind = ?1 AND local = ?2", params![kind as i64, local], |row| row.get(0));
        found.optional().map_err(problem)
    }

    /// Notes that something was added or changed here. `topic` is that of a new memory.
    pub(crate) fn changed(&self, kind: Kind, local: i64, topic: Option<&str>) -> Result<()> {
        let uid = match (self.uid(kind, local)?, topic) {
            (Some(uid), _) => uid,
            (None, Some(topic)) => format!("topic:{topic}"),
            (None, None) => self.db.query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0)).map_err(problem)?,
        };
        self.put(kind, &uid, Some(local), self.stamp()?, self.own_number()?)
    }

    /// Notes that something was deleted here.
    pub(crate) fn removed(&self, kind: Kind, local: i64) -> Result<()> {
        match self.uid(kind, local)? {
            Some(uid) => self.put(kind, &uid, None, self.stamp()?, self.own_number()?),
            None => Ok(()),
        }
    }

    /// The turns go with their chat, so nobody needs to hear about each of them.
    pub(crate) fn forget_turns(&self, chat: i64) -> Result<()> {
        self.db.execute("DELETE FROM records WHERE kind = 3 AND local IN (SELECT id FROM turns WHERE chat = ?1)", [chat]).map_err(problem)?;
        Ok(())
    }

    /// Goes up whenever there is something new for other devices.
    pub fn newest(&self) -> Result<i64> {
        self.db.query_row("SELECT coalesce(max(seq), 0) FROM records", [], |row| row.get(0)).map_err(problem)
    }

    fn data(&self, kind: Kind, local: i64) -> Result<Value> {
        let text = |text: Option<String>| text.and_then(|text| serde_json::from_str::<Value>(&text).ok()).unwrap_or_default();
        match kind {
            Kind::Memory => self.db.query_row("SELECT topic, text, updated FROM memories WHERE id = ?1", [local], |row| {
                Ok(json!({"topic": row.get::<_, Option<String>>(0)?, "text": row.get::<_, String>(1)?, "updated": row.get::<_, i64>(2)?}))
            }),
            Kind::Chat => self.db.query_row("SELECT title, updated FROM chats WHERE id = ?1", [local], |row| {
                Ok(json!({"title": row.get::<_, String>(0)?, "updated": row.get::<_, i64>(1)?}))
            }),
            Kind::Turn => self.db.query_row(
                "SELECT r.uid, t.question, t.thought, t.answer, t.steps, t.done, t.asked FROM turns t JOIN records r ON r.kind = 2 AND r.local = t.chat WHERE t.id = ?1",
                [local],
                |row| {
                    Ok(json!({
                        "chat": row.get::<_, String>(0)?, "question": row.get::<_, String>(1)?, "thought": row.get::<_, String>(2)?,
                        "answer": row.get::<_, String>(3)?, "steps": text(row.get(4)?), "done": text(row.get(5)?), "asked": row.get::<_, i64>(6)?,
                    }))
                },
            ),
        }
        .map_err(problem)
    }

    /// What changed here after `after`, in parts. `share` tells which kinds the other device may have.
    pub fn changes(&self, after: i64, share: impl Fn(Kind) -> bool) -> Result<Changes> {
        let rows = self.list(
            "SELECT kind, uid, local, stamp, device, seq FROM records WHERE seq > ?1 ORDER BY seq LIMIT ?2",
            [after, MOST_RECORDS],
            |row| Ok((Kind::from(row.get(0)?), row.get::<_, String>(1)?, row.get::<_, Option<i64>>(2)?, row.get(3)?, row.get(4)?, row.get::<_, i64>(5)?)),
        )?;
        let mut changes = Changes { records: Vec::new(), next: after, more: rows.len() as i64 == MOST_RECORDS };
        let mut size = 0;
        for (kind, uid, local, stamp, device, seq) in rows {
            if size > MOST_BYTES {
                changes.more = true;
                break;
            }
            changes.next = seq;
            if share(kind) {
                let data = local.map_or(Ok(Value::Null), |id| self.data(kind, id))?;
                size += data.to_string().len();
                changes.records.push(Record { kind, uid, stamp, device, data });
            }
        }
        Ok(changes)
    }

    fn known(&self, kind: Kind, uid: &str) -> Result<Option<Known>> {
        let read = |row: &rusqlite::Row| Ok(Known { local: row.get(0)?, stamp: row.get(1)?, device: row.get(2)? });
        self.db.query_row("SELECT local, stamp, device FROM records WHERE kind = ?1 AND uid = ?2", params![kind as i64, uid], read).optional().map_err(problem)
    }

    /// Takes over what is newer than here.
    pub fn apply(&self, records: &[Record], share: impl Fn(Kind) -> bool) -> Result<News> {
        self.whole(|| {
            let mut news = News::default();
            for record in records.iter().filter(|record| share(record.kind)) {
                if record.stamp / COUNTER > crate::now() + MAX_AHEAD_MS {
                    return Err("The clocks of your devices differ. Set both to the right time.".into());
                }
                let known = self.known(record.kind, &record.uid)?;
                if known.as_ref().is_some_and(|mine| (record.stamp, record.device) <= (mine.stamp, mine.device)) {
                    continue;
                }
                let local = known.and_then(|mine| mine.local);
                if self.take(record, local)? {
                    match record.kind {
                        Kind::Memory => news.memories = true,
                        Kind::Chat | Kind::Turn => news.chats = true,
                    }
                }
            }
            Ok(news)
        })
    }

    fn run(&self, sql: &str, values: impl rusqlite::Params) -> Result<i64> {
        self.db.execute(sql, values).map_err(problem)?;
        Ok(self.db.last_insert_rowid())
    }

    /// False if there was nothing to do.
    fn take(&self, record: &Record, local: Option<i64>) -> Result<bool> {
        let (data, uid) = (&record.data, record.uid.as_str());
        let text = |name: &str| data[name].as_str().unwrap_or_default();
        let time = |name: &str| data[name].as_i64().unwrap_or_default();
        let keep = |local: Option<i64>| self.put(record.kind, uid, local, record.stamp, record.device).map(|()| true);
        if data.is_null() {
            if let Some(id) = local {
                match record.kind {
                    Kind::Memory => self.run("DELETE FROM memories WHERE id = ?1", [id])?,
                    Kind::Chat => {
                        self.forget_turns(id)?;
                        self.run("DELETE FROM chats WHERE id = ?1", [id])?
                    }
                    Kind::Turn => self.run("DELETE FROM turns WHERE id = ?1", [id])?,
                };
            }
            return keep(None);
        }
        match (record.kind, local) {
            (Kind::Memory, Some(id)) => {
                self.run("UPDATE memories SET text = ?2, updated = ?3 WHERE id = ?1", params![id, text("text"), time("updated")])?;
                keep(local)
            }
            (Kind::Memory, None) => {
                // The user may have told both devices the same. All of them then keep the copy with the lower name.
                let twin = self.db.query_row(
                    "SELECT m.id, r.uid FROM memories m JOIN records r ON r.kind = 1 AND r.local = m.id WHERE m.text = ?1",
                    [text("text")],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                );
                if let Some((id, other)) = twin.optional().map_err(problem)? {
                    if other.as_str() < uid {
                        self.put(Kind::Memory, uid, None, self.stamp()?.max(record.stamp + 1), self.own_number()?)?;
                        return Ok(false);
                    }
                    self.removed(Kind::Memory, id)?;
                    self.run("DELETE FROM memories WHERE id = ?1", [id])?;
                }
                let topic = uid.strip_prefix("topic:");
                keep(Some(self.run("INSERT INTO memories (topic, text, updated) VALUES (?1, ?2, ?3)", params![topic, text("text"), time("updated")])?))
            }
            (Kind::Chat, Some(id)) => {
                self.run("UPDATE chats SET title = ?2, updated = max(updated, ?3) WHERE id = ?1", params![id, text("title"), time("updated")])?;
                keep(local)
            }
            (Kind::Chat, None) => keep(Some(self.run("INSERT INTO chats (title, updated) VALUES (?1, ?2)", params![text("title"), time("updated")])?)),
            (Kind::Turn, _) => {
                let chat = match self.known(Kind::Chat, text("chat"))? {
                    Some(Known { local: Some(chat), .. }) => chat,
                    // The chat was deleted, and its turns with it.
                    Some(_) => return Ok(false),
                    // Its title comes later. Any real version wins over this one.
                    None => {
                        let chat = self.run("INSERT INTO chats (title, updated) VALUES (?1, ?2)", params![crate::title_from(text("question")), time("asked")])?;
                        self.put(Kind::Chat, text("chat"), Some(chat), 0, 0)?;
                        chat
                    }
                };
                let done = (!data["done"].is_null()).then(|| data["done"].to_string());
                let steps = data["steps"].to_string();
                let id = match local {
                    Some(id) => {
                        self.run(
                            "UPDATE turns SET thought = ?2, answer = ?3, steps = ?4, done = ?5 WHERE id = ?1",
                            params![id, text("thought"), text("answer"), steps, done],
                        )?;
                        id
                    }
                    None => self.run(
                        "INSERT INTO turns (chat, question, thought, answer, steps, done, asked) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![chat, text("question"), text("thought"), text("answer"), steps, done, time("asked")],
                    )?,
                };
                self.run("UPDATE chats SET updated = max(updated, ?2) WHERE id = ?1", params![chat, time("asked")])?;
                keep(Some(id))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Fact;

    /// Copies everything both ways until nothing changes.
    fn sync(a: &Store, b: &Store) {
        for _ in 0..4 {
            for (from, to) in [(a, b), (b, a)] {
                let mut after = 0;
                loop {
                    let part = from.changes(after, |_| true).unwrap();
                    to.apply(&part.records, |_| true).unwrap();
                    after = part.next;
                    if !part.more {
                        break;
                    }
                }
            }
        }
    }
    fn remember(store: &Store, topic: Option<&str>, text: &str) -> i64 {
        store.remember(&Fact { topic: topic.map(String::from), text: text.into() }).unwrap().unwrap().memory.id
    }
    fn texts(store: &Store) -> Vec<String> {
        let mut all: Vec<String> = store.memories().unwrap().into_iter().map(|memory| memory.text).collect();
        all.sort();
        all
    }
    fn questions(store: &Store) -> Vec<(String, Vec<String>)> {
        let mut all: Vec<_> = store.chats("").unwrap().into_iter().map(|chat| (chat.title, store.turns(chat.id).unwrap().into_iter().map(|turn| turn.question + "/" + &turn.answer).collect())).collect();
        all.sort();
        all
    }
    fn pause() {
        std::thread::sleep(std::time::Duration::from_millis(3));
    }

    #[test]
    fn memories_reach_the_other_device() {
        let (a, b) = (Store::in_memory().unwrap(), Store::in_memory().unwrap());
        remember(&a, Some("city"), "I live in Lagos");
        remember(&a, None, "I like tea");
        remember(&b, None, "I like tea");
        pause();
        let city = remember(&b, Some("city"), "I live in Abuja");
        sync(&a, &b);
        assert_eq!(texts(&a), ["I like tea", "I live in Abuja"]);
        assert_eq!(texts(&b), texts(&a));

        // The later change wins, whichever device made it.
        let tea = a.memories().unwrap().into_iter().find(|memory| memory.text.contains("tea")).unwrap();
        a.edit_memory(tea.id, "I like green tea").unwrap();
        b.forget(city).unwrap();
        sync(&b, &a);
        assert_eq!((texts(&a), texts(&b)), (vec!["I like green tea".to_string()], vec!["I like green tea".to_string()]));
        remember(&a, Some("city"), "I live in Jos");
        sync(&a, &b);
        assert_eq!(texts(&b), ["I like green tea", "I live in Jos"]);
        // Nothing goes back and forth for ever.
        let before = (a.newest().unwrap(), b.newest().unwrap());
        sync(&a, &b);
        assert_eq!((a.newest().unwrap(), b.newest().unwrap()), before);
    }

    #[test]
    fn a_chat_that_went_on_in_two_places_keeps_all_questions() {
        let (a, b) = (Store::in_memory().unwrap(), Store::in_memory().unwrap());
        let chat = a.new_chat("one").unwrap();
        let turn = a.ask(chat.id, "one").unwrap();
        a.answer(turn, "", "1", &json!([]), &json!({"tokens": 1})).unwrap();
        sync(&a, &b);
        let there = b.chats("").unwrap()[0].id;
        pause();
        b.ask(there, "two").unwrap();
        pause();
        a.ask(chat.id, "three").unwrap();
        b.rename_chat(there, "Numbers").unwrap();
        sync(&a, &b);
        let all = [("Numbers".to_string(), vec!["one/1".to_string(), "two/".to_string(), "three/".to_string()])];
        assert_eq!((questions(&a).as_slice(), questions(&b).as_slice()), (all.as_slice(), all.as_slice()));
        assert_eq!(b.chats("three").unwrap().len(), 1);

        // A question that was asked elsewhere in the meantime doesn't bring a deleted chat back.
        a.delete_chat(chat.id).unwrap();
        b.ask(there, "four").unwrap();
        sync(&b, &a);
        assert!(questions(&a).is_empty() && questions(&b).is_empty());
    }

    #[test]
    fn turns_may_arrive_before_their_chat() {
        let (a, b) = (Store::in_memory().unwrap(), Store::in_memory().unwrap());
        let chat = a.new_chat("one").unwrap();
        a.ask(chat.id, "one").unwrap();
        a.rename_chat(chat.id, "Later title").unwrap();
        sync(&a, &b);
        assert_eq!(questions(&b), [("Later title".to_string(), vec!["one/".to_string()])]);
    }

    #[test]
    fn only_what_is_shared_leaves_or_enters() {
        let (a, b) = (Store::in_memory().unwrap(), Store::in_memory().unwrap());
        remember(&a, None, "private");
        a.new_chat("public").unwrap();
        let part = a.changes(0, |kind| kind != Kind::Memory).unwrap();
        assert_eq!((part.records.len(), part.next), (1, a.newest().unwrap()));
        let all = a.changes(0, |_| true).unwrap();
        assert_eq!(b.apply(&all.records, |kind| kind != Kind::Memory).unwrap(), News { memories: false, chats: true });
        assert!(texts(&b).is_empty());

        let mut wrong = all.records[0].clone();
        wrong.stamp = i64::MAX;
        assert!(b.apply(&[wrong], |_| true).unwrap_err().contains("clocks"));
    }

    #[test]
    fn data_from_before_this_version_is_shared_too() {
        let db = rusqlite::Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        db.execute_batch(
            "INSERT INTO chats VALUES (7, 'Old', 1700000000000);
             INSERT INTO turns (chat, question, answer) VALUES (7, 'q1', 'a1'), (7, 'q2', 'a2');
             INSERT INTO memories (topic, text, updated) VALUES ('name', 'My name is Ada', 1700000000000), (NULL, 'I like tea', 1700000000000);",
        )
        .unwrap();
        let (a, b) = (Store::set_up(db).unwrap(), Store::in_memory().unwrap());
        sync(&a, &b);
        assert_eq!(texts(&b), ["I like tea", "My name is Ada"]);
        assert_eq!(questions(&b), [("Old".to_string(), vec!["q1/a1".to_string(), "q2/a2".to_string()])]);
    }
}
