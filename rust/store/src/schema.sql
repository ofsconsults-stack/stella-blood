CREATE TABLE chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  updated INTEGER NOT NULL
);

-- `done` is how the reply ended, as JSON. It stays NULL if the reply was never finished.
CREATE TABLE turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat INTEGER NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  thought TEXT NOT NULL DEFAULT '',
  answer TEXT NOT NULL DEFAULT '',
  -- The tools that were used, as JSON.
  steps TEXT NOT NULL DEFAULT '[]',
  done TEXT
);
CREATE INDEX turns_by_chat ON turns (chat);

-- Work that Stella does in the background. The app decides what `data` holds.
CREATE TABLE agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  data TEXT NOT NULL
);

-- Small values that belong to a skill or a part of the app, as JSON.
CREATE TABLE settings (
  scope TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (scope, key)
) WITHOUT ROWID;

-- A new fact about the same topic, such as "name", replaces the old one.
CREATE TABLE memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT UNIQUE,
  text TEXT NOT NULL,
  updated INTEGER NOT NULL
);

CREATE VIRTUAL TABLE turns_text USING fts5 (question, answer, content = turns, content_rowid = id, tokenize = 'porter unicode61 remove_diacritics 2');
CREATE TRIGGER turns_added AFTER INSERT ON turns BEGIN
  INSERT INTO turns_text (rowid, question, answer) VALUES (new.id, new.question, new.answer);
END;
CREATE TRIGGER turns_removed AFTER DELETE ON turns BEGIN
  INSERT INTO turns_text (turns_text, rowid, question, answer) VALUES ('delete', old.id, old.question, old.answer);
END;
CREATE TRIGGER turns_changed AFTER UPDATE ON turns BEGIN
  INSERT INTO turns_text (turns_text, rowid, question, answer) VALUES ('delete', old.id, old.question, old.answer);
  INSERT INTO turns_text (rowid, question, answer) VALUES (new.id, new.question, new.answer);
END;

CREATE VIRTUAL TABLE memories_text USING fts5 (text, content = memories, content_rowid = id, tokenize = 'porter unicode61 remove_diacritics 2');
CREATE TRIGGER memories_added AFTER INSERT ON memories BEGIN
  INSERT INTO memories_text (rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER memories_removed AFTER DELETE ON memories BEGIN
  INSERT INTO memories_text (memories_text, rowid, text) VALUES ('delete', old.id, old.text);
END;
CREATE TRIGGER memories_changed AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_text (memories_text, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO memories_text (rowid, text) VALUES (new.id, new.text);
END;

-- Deleted text is overwritten, not only unlinked.
INSERT INTO turns_text (turns_text, rank) VALUES ('secure-delete', 1);
INSERT INTO memories_text (memories_text, rank) VALUES ('secure-delete', 1);

PRAGMA user_version = 1;
