package history

// seq keeps the arrival order: two messages in the same millisecond still page in a stable order,
// and an upsert keeps the original position.
const schema = `
CREATE TABLE IF NOT EXISTS fagulha_chats (
	id              TEXT PRIMARY KEY,
	title           TEXT NOT NULL DEFAULT '',
	kind            TEXT NOT NULL,
	unread          INTEGER NOT NULL DEFAULT 0,
	last_message_id TEXT NOT NULL DEFAULT '',
	last_timestamp  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS fagulha_messages (
	seq             INTEGER PRIMARY KEY AUTOINCREMENT,
	chat_id         TEXT NOT NULL,
	id              TEXT NOT NULL,
	sender_id       TEXT NOT NULL,
	sender_name     TEXT NOT NULL,
	from_me         INTEGER NOT NULL,
	timestamp       INTEGER NOT NULL,
	text            TEXT,
	reply_to_id     TEXT,
	reply_to_text   TEXT,
	media_kind      TEXT,
	media_mime      TEXT,
	media_file_name TEXT,
	UNIQUE (chat_id, id)
);
CREATE INDEX IF NOT EXISTS fagulha_messages_page ON fagulha_messages (chat_id, timestamp, seq);
CREATE INDEX IF NOT EXISTS fagulha_chats_recent ON fagulha_chats (last_timestamp);
`

// addedColumns came after the first release. SQLite has no "ADD COLUMN IF NOT EXISTS", so Migrate
// adds only the ones the table still lacks: the history on disk is real user data and is never
// recreated.
var addedColumns = []struct {
	table, column, definition string
}{
	{"fagulha_chats", "title_fallback", "INTEGER NOT NULL DEFAULT 0"},
	{"fagulha_messages", "media_size", "INTEGER"},
	{"fagulha_messages", "media_duration", "INTEGER"},
	{"fagulha_messages", "media_width", "INTEGER"},
	{"fagulha_messages", "media_height", "INTEGER"},
	{"fagulha_messages", "media_thumbnail", "TEXT"},
	{"fagulha_messages", "media_path", "TEXT"},
	{"fagulha_messages", "media_caption", "TEXT"},
}

const messageColumns = `m.id, m.chat_id, m.sender_id, m.sender_name, m.from_me, m.timestamp, m.text,
	m.reply_to_id, m.reply_to_text, m.media_kind, m.media_mime, m.media_file_name, m.media_size,
	m.media_duration, m.media_width, m.media_height, m.media_thumbnail, m.media_path, m.media_caption`
