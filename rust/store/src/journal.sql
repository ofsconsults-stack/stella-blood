-- Which version of a memory, chat or turn this device has, so that linked devices can exchange them.
CREATE TABLE records (
  -- 1 is a memory, 2 a chat, 3 a turn.
  kind INTEGER NOT NULL,
  -- The same on all devices.
  uid TEXT NOT NULL,
  -- The id in its own table here. NULL if it was deleted.
  local INTEGER,
  -- When it was changed, and on which device. See journal.rs.
  stamp INTEGER NOT NULL,
  device INTEGER NOT NULL,
  -- Goes up with every change that this device makes or receives.
  seq INTEGER NOT NULL,
  PRIMARY KEY (kind, uid)
) WITHOUT ROWID;
CREATE UNIQUE INDEX records_by_seq ON records (seq);
CREATE INDEX records_by_stamp ON records (stamp);
CREATE UNIQUE INDEX records_by_local ON records (kind, local);

-- Turns of one chat may come from two devices, so their ids don't tell the order.
ALTER TABLE turns ADD COLUMN asked INTEGER NOT NULL DEFAULT 0;
UPDATE turns SET asked = (SELECT updated FROM chats WHERE chats.id = turns.chat);

-- Two devices that know the same topic, such as "name", mean the same memory.
INSERT INTO records SELECT 1, coalesce('topic:' || topic, lower(hex(randomblob(16)))), id, updated * 65536, 0, row_number() OVER (ORDER BY id) FROM memories;
INSERT INTO records SELECT 2, lower(hex(randomblob(16))), id, updated * 65536, 0, (SELECT count(*) FROM memories) + row_number() OVER (ORDER BY id) FROM chats;
INSERT INTO records SELECT 3, lower(hex(randomblob(16))), id, asked * 65536, 0, (SELECT count(*) FROM memories) + (SELECT count(*) FROM chats) + row_number() OVER (ORDER BY id) FROM turns;

-- Decides between two changes with the same stamp.
INSERT OR IGNORE INTO settings VALUES ('link', 'number', abs(random() / 2) + 1);

PRAGMA user_version = 2;
