// Package history keeps the local copy of chats and messages of one provider. whatsmeow does not
// store messages, so this table is the only history the app has offline.
package history

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"math"
	"slices"
	"time"

	"github.com/mateusseiboth/fagulha/sidecar/internal/database"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// ErrNotFound is returned when a chat or message is not in the local history.
var ErrNotFound = errors.New("registro não encontrado no histórico local")

// ChatInfo is what a provider knows about a chat besides its messages. IsFallbackTitle marks a title
// made up when no name was known (the formatted number): it fills an empty title but never replaces a
// real name.
type ChatInfo struct {
	ID              string
	Title           string
	Kind            domain.ChatKind
	IsFallbackTitle bool
}

type HistoryStore struct {
	db *sql.DB
}

func NewHistoryStore(db *sql.DB) *HistoryStore {
	return &HistoryStore{db: db}
}

func (s *HistoryStore) Migrate(ctx context.Context) error {
	if _, err := s.db.ExecContext(ctx, schema); err != nil {
		return storeError("migrar histórico", err)
	}
	for _, added := range addedColumns {
		if err := database.AddColumnWhenMissing(ctx, s.db, added.table, added.column, added.definition); err != nil {
			return storeError("migrar histórico", err)
		}
	}
	return nil
}

// SaveMessage inserts or updates a message. A new delivery of the same message never erases what was
// learned later: the downloaded file, the preview, a further status, the reactions and the edited,
// forwarded and deleted marks stay. A message deleted for everyone is never filled again.
func (s *HistoryStore) SaveMessage(ctx context.Context, m domain.Message) error {
	query := `
INSERT INTO fagulha_messages (chat_id, id, sender_id, sender_name, from_me, timestamp, text,
	reply_to_id, reply_to_text, media_kind, media_mime, media_file_name, media_size, media_duration,
	media_width, media_height, media_thumbnail, media_path, media_caption,
	status, reactions, edited, deleted, forwarded)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (chat_id, id) DO UPDATE SET
	sender_id = excluded.sender_id, sender_name = excluded.sender_name, from_me = excluded.from_me,
	timestamp = excluded.timestamp, text = excluded.text, reply_to_id = excluded.reply_to_id,
	reply_to_text = excluded.reply_to_text, media_kind = excluded.media_kind,
	media_mime = excluded.media_mime, media_file_name = excluded.media_file_name,
	media_size = excluded.media_size, media_duration = excluded.media_duration,
	media_width = excluded.media_width, media_height = excluded.media_height,
	media_thumbnail = COALESCE(excluded.media_thumbnail, fagulha_messages.media_thumbnail),
	media_path = COALESCE(excluded.media_path, fagulha_messages.media_path),
	media_caption = excluded.media_caption,
	status = CASE WHEN ` + fmt.Sprintf(statusRank, "excluded.status") + ` >= ` + fmt.Sprintf(statusRank, "fagulha_messages.status") + `
		THEN excluded.status ELSE fagulha_messages.status END,
	reactions = COALESCE(excluded.reactions, fagulha_messages.reactions),
	edited = MAX(excluded.edited, fagulha_messages.edited),
	deleted = MAX(excluded.deleted, fagulha_messages.deleted),
	forwarded = MAX(excluded.forwarded, fagulha_messages.forwarded)
WHERE fagulha_messages.deleted = 0`
	if _, err := s.db.ExecContext(ctx, query, buildMessageArgs(m)...); err != nil {
		return storeError("salvar mensagem", err)
	}
	return nil
}

// ReplaceMessage writes every field of a message already in the history as given, without the merge
// rules of SaveMessage: it is how a status, a reaction, an edit or a deletion is applied.
func (s *HistoryStore) ReplaceMessage(ctx context.Context, m domain.Message) error {
	const query = `
UPDATE fagulha_messages SET sender_id = ?3, sender_name = ?4, from_me = ?5, timestamp = ?6, text = ?7,
	reply_to_id = ?8, reply_to_text = ?9, media_kind = ?10, media_mime = ?11, media_file_name = ?12,
	media_size = ?13, media_duration = ?14, media_width = ?15, media_height = ?16,
	media_thumbnail = ?17, media_path = ?18, media_caption = ?19,
	status = ?20, reactions = ?21, edited = ?22, deleted = ?23, forwarded = ?24
WHERE chat_id = ?1 AND id = ?2`
	result, err := s.db.ExecContext(ctx, query, buildMessageArgs(m)...)
	if err != nil {
		return storeError("atualizar mensagem", err)
	}
	return requireAffected(result, "atualizar mensagem", fmt.Sprintf("mensagem %s", m.ID))
}

// DeleteMessage removes a message from the local history only. When it was the last message of the
// chat, the newest one left takes its place.
func (s *HistoryStore) DeleteMessage(ctx context.Context, chatID, id string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return storeError("abrir transação para apagar mensagem", err)
	}
	defer func() { _ = tx.Rollback() }()
	result, err := tx.ExecContext(ctx, `DELETE FROM fagulha_messages WHERE chat_id = ? AND id = ?`, chatID, id)
	if err != nil {
		return storeError("apagar mensagem", err)
	}
	if err := requireAffected(result, "apagar mensagem", fmt.Sprintf("mensagem %s", id)); err != nil {
		return err
	}
	const relink = `UPDATE fagulha_chats SET last_message_id = COALESCE((SELECT m.id FROM fagulha_messages m
	WHERE m.chat_id = ?1 ORDER BY m.timestamp DESC, m.seq DESC LIMIT 1), '')
WHERE id = ?1 AND last_message_id = ?2`
	if _, err := tx.ExecContext(ctx, relink, chatID, id); err != nil {
		return storeError("trocar última mensagem do chat", err)
	}
	if err := tx.Commit(); err != nil {
		return storeError("confirmar exclusão de mensagem", err)
	}
	return nil
}

// ListOwnUnread returns my newest messages of a chat that the other side has not read yet.
func (s *HistoryStore) ListOwnUnread(ctx context.Context, chatID string, limit int) ([]domain.Message, error) {
	query := `SELECT ` + messageColumns + ` FROM fagulha_messages m
WHERE m.chat_id = ? AND m.from_me = 1 AND m.deleted = 0 AND COALESCE(m.status, '') <> 'read'
ORDER BY m.timestamp DESC, m.seq DESC LIMIT ?`
	rows, err := s.db.QueryContext(ctx, query, chatID, limit)
	if err != nil {
		return nil, storeError("listar mensagens minhas não lidas", err)
	}
	defer func() { _ = rows.Close() }()
	return scanMessages(rows)
}

// FindChatsOfMessage returns the chats holding a message with this id, for networks whose updates
// name the message but not the chat.
func (s *HistoryStore) FindChatsOfMessage(ctx context.Context, id string) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT chat_id FROM fagulha_messages WHERE id = ? ORDER BY chat_id`, id)
	if err != nil {
		return nil, storeError("procurar conversa da mensagem", err)
	}
	defer func() { _ = rows.Close() }()
	chats := []string{}
	for rows.Next() {
		var chatID string
		if err := rows.Scan(&chatID); err != nil {
			return nil, storeError("ler conversa da mensagem", err)
		}
		chats = append(chats, chatID)
	}
	if err := rows.Err(); err != nil {
		return nil, storeError("percorrer conversas da mensagem", err)
	}
	return chats, nil
}

// SetMediaPath records where the file of a message was downloaded.
func (s *HistoryStore) SetMediaPath(ctx context.Context, chatID, id, path string) error {
	const query = `UPDATE fagulha_messages SET media_path = ?3 WHERE chat_id = ?1 AND id = ?2`
	result, err := s.db.ExecContext(ctx, query, chatID, id, path)
	if err != nil {
		return storeError("gravar caminho da mídia", err)
	}
	return requireAffected(result, "gravar caminho da mídia", fmt.Sprintf("mensagem %s", id))
}

func (s *HistoryStore) FindMessage(ctx context.Context, chatID, id string) (domain.Message, error) {
	query := `SELECT ` + messageColumns + ` FROM fagulha_messages m WHERE m.chat_id = ? AND m.id = ?`
	var row messageRow
	err := s.db.QueryRowContext(ctx, query, chatID, id).Scan(row.targets()...)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Message{}, fmt.Errorf("mensagem %s: %w", id, ErrNotFound)
	}
	if err != nil {
		return domain.Message{}, storeError("ler mensagem", err)
	}
	return row.toMessage(), nil
}

// ListMessages returns up to limit messages older than before (or the newest ones when before is
// empty), oldest first.
func (s *HistoryStore) ListMessages(ctx context.Context, chatID, before string, limit int) ([]domain.Message, error) {
	cursor, err := s.findCursor(ctx, chatID, before)
	if err != nil {
		return nil, err
	}
	query := `SELECT ` + messageColumns + ` FROM fagulha_messages m
WHERE m.chat_id = ? AND (m.timestamp, m.seq) < (?, ?)
ORDER BY m.timestamp DESC, m.seq DESC LIMIT ?`
	rows, err := s.db.QueryContext(ctx, query, chatID, cursor.timestamp, cursor.seq, limit)
	if err != nil {
		return nil, storeError("listar mensagens", err)
	}
	defer func() { _ = rows.Close() }()
	messages, err := scanMessages(rows)
	if err != nil {
		return nil, err
	}
	slices.Reverse(messages)
	return messages, nil
}

type pageCursor struct {
	timestamp int64
	seq       int64
}

func (s *HistoryStore) findCursor(ctx context.Context, chatID, before string) (pageCursor, error) {
	if before == "" {
		return pageCursor{timestamp: math.MaxInt64, seq: math.MaxInt64}, nil
	}
	const query = `SELECT timestamp, seq FROM fagulha_messages WHERE chat_id = ? AND id = ?`
	var cursor pageCursor
	err := s.db.QueryRowContext(ctx, query, chatID, before).Scan(&cursor.timestamp, &cursor.seq)
	if errors.Is(err, sql.ErrNoRows) {
		return cursor, fmt.Errorf("mensagem de referência %s: %w", before, ErrNotFound)
	}
	if err != nil {
		return cursor, storeError("ler cursor de paginação", err)
	}
	return cursor, nil
}

func scanMessages(rows *sql.Rows) ([]domain.Message, error) {
	messages := []domain.Message{}
	for rows.Next() {
		var row messageRow
		if err := rows.Scan(row.targets()...); err != nil {
			return nil, storeError("ler linha de mensagem", err)
		}
		messages = append(messages, row.toMessage())
	}
	if err := rows.Err(); err != nil {
		return nil, storeError("percorrer mensagens", err)
	}
	return messages, nil
}

// SaveChat inserts the chat or updates it. The title follows RenameChat: an empty one never overwrites a
// known title and a fallback never replaces a real name.
func (s *HistoryStore) SaveChat(ctx context.Context, chat ChatInfo) error {
	const query = `
INSERT INTO fagulha_chats (id, title, kind, title_fallback) VALUES (?, ?, ?, ?)
ON CONFLICT (id) DO UPDATE SET kind = excluded.kind`
	if _, err := s.db.ExecContext(ctx, query, chat.ID, chat.Title, string(chat.Kind), chat.IsFallbackTitle); err != nil {
		return storeError("salvar chat", err)
	}
	if _, err := s.RenameChat(ctx, chat); err != nil {
		return err
	}
	return nil
}

type storedTitle struct {
	title      string
	isFallback bool
}

// RenameChat changes the title of a chat already in the history and reports whether it changed.
func (s *HistoryStore) RenameChat(ctx context.Context, chat ChatInfo) (bool, error) {
	var current storedTitle
	const read = `SELECT title, title_fallback FROM fagulha_chats WHERE id = ?`
	err := s.db.QueryRowContext(ctx, read, chat.ID).Scan(&current.title, &current.isFallback)
	if errors.Is(err, sql.ErrNoRows) {
		return false, fmt.Errorf("chat %s: %w", chat.ID, ErrNotFound)
	}
	if err != nil {
		return false, storeError("ler título do chat", err)
	}
	if !isBetterTitle(current, chat) {
		return false, nil
	}
	const write = `UPDATE fagulha_chats SET title = ?2, title_fallback = ?3 WHERE id = ?1`
	if _, err := s.db.ExecContext(ctx, write, chat.ID, chat.Title, chat.IsFallbackTitle); err != nil {
		return false, storeError("renomear chat", err)
	}
	return true, nil
}

// isBetterTitle: a real name always wins over what is stored; a fallback only fills an empty or
// another fallback title.
func isBetterTitle(current storedTitle, next ChatInfo) bool {
	if next.Title == "" || (next.Title == current.title && next.IsFallbackTitle == current.isFallback) {
		return false
	}
	if !next.IsFallbackTitle {
		return true
	}
	return current.title == "" || current.isFallback
}

// ListUntitledChats returns the chats still without a real name, to be named again when contacts or
// the connection arrive.
func (s *HistoryStore) ListUntitledChats(ctx context.Context) ([]ChatInfo, error) {
	const query = `SELECT id, title, kind, title_fallback FROM fagulha_chats
WHERE title = '' OR title_fallback = 1 ORDER BY id`
	rows, err := s.db.QueryContext(ctx, query)
	if err != nil {
		return nil, storeError("listar chats sem nome", err)
	}
	defer func() { _ = rows.Close() }()
	chats := []ChatInfo{}
	for rows.Next() {
		var chat ChatInfo
		if err := rows.Scan(&chat.ID, &chat.Title, &chat.Kind, &chat.IsFallbackTitle); err != nil {
			return nil, storeError("ler chat sem nome", err)
		}
		chats = append(chats, chat)
	}
	if err := rows.Err(); err != nil {
		return nil, storeError("percorrer chats sem nome", err)
	}
	return chats, nil
}

// TouchChat adds unreadDelta to the counter and moves the last message forward when the given one is
// not older than the current. An empty messageID only changes the counter.
func (s *HistoryStore) TouchChat(ctx context.Context, chatID, messageID string, timestamp int64, unreadDelta int) error {
	const query = `
UPDATE fagulha_chats SET
	unread = unread + ?3,
	last_message_id = CASE WHEN ?2 <> '' AND ?4 >= last_timestamp THEN ?2 ELSE last_message_id END,
	last_timestamp = CASE WHEN ?2 <> '' AND ?4 >= last_timestamp THEN ?4 ELSE last_timestamp END
WHERE id = ?1`
	return s.execOnChat(ctx, "atualizar chat", query, chatID, messageID, unreadDelta, timestamp)
}

func (s *HistoryStore) SetUnread(ctx context.Context, chatID string, unread int) error {
	const query = `UPDATE fagulha_chats SET unread = ?2 WHERE id = ?1`
	return s.execOnChat(ctx, "atualizar não lidas", query, chatID, unread)
}

func (s *HistoryStore) execOnChat(ctx context.Context, action, query string, args ...any) error {
	result, err := s.db.ExecContext(ctx, query, args...)
	if err != nil {
		return storeError(action, err)
	}
	return requireAffected(result, action, fmt.Sprintf("chat %v", args[0]))
}

func requireAffected(result sql.Result, action, target string) error {
	affected, err := result.RowsAffected()
	if err != nil {
		return storeError(action, err)
	}
	if affected == 0 {
		return fmt.Errorf("%s: %w", target, ErrNotFound)
	}
	return nil
}

const chatQuery = `SELECT c.id, c.title, c.kind, c.unread, COALESCE(s.muted_until, 0), COALESCE(s.archived, 0),
	` + messageColumns + `
FROM fagulha_chats c
LEFT JOIN fagulha_chat_settings s ON s.chat_id = c.id
LEFT JOIN fagulha_messages m ON m.chat_id = c.id AND m.id = c.last_message_id`

func (s *HistoryStore) FindChat(ctx context.Context, id string) (domain.Chat, error) {
	rows, err := s.db.QueryContext(ctx, chatQuery+` WHERE c.id = ?`, id)
	if err != nil {
		return domain.Chat{}, storeError("ler chat", err)
	}
	defer func() { _ = rows.Close() }()
	chats, err := scanChats(rows)
	if err != nil {
		return domain.Chat{}, err
	}
	if len(chats) == 0 {
		return domain.Chat{}, fmt.Errorf("chat %s: %w", id, ErrNotFound)
	}
	return chats[0], nil
}

func (s *HistoryStore) ListChats(ctx context.Context) ([]domain.Chat, error) {
	rows, err := s.db.QueryContext(ctx, chatQuery+` ORDER BY c.last_timestamp DESC, c.title, c.id`)
	if err != nil {
		return nil, storeError("listar chats", err)
	}
	defer func() { _ = rows.Close() }()
	return scanChats(rows)
}

func scanChats(rows *sql.Rows) ([]domain.Chat, error) {
	chats := []domain.Chat{}
	for rows.Next() {
		var chat domain.Chat
		var last messageRow
		var mutedUntil int64
		targets := append([]any{&chat.ID, &chat.Title, &chat.Kind, &chat.Unread, &mutedUntil, &chat.Archived}, last.targets()...)
		if err := rows.Scan(targets...); err != nil {
			return nil, storeError("ler linha de chat", err)
		}
		chat.LastMessage = last.toOptionalMessage()
		chat.Muted, chat.MutedUntil = resolveMute(mutedUntil, now())
		chats = append(chats, chat)
	}
	if err := rows.Err(); err != nil {
		return nil, storeError("percorrer chats", err)
	}
	return chats, nil
}

// MutedForever is the stored muted_until of a chat muted with no end.
const MutedForever = -1

// now is the clock that decides whether a mute already ended.
var now = func() int64 { return time.Now().UnixMilli() }

// resolveMute: a mute in the past counts as not muted; forever has no end to show.
func resolveMute(mutedUntil, current int64) (bool, int64) {
	if mutedUntil == MutedForever {
		return true, 0
	}
	if mutedUntil > current {
		return true, mutedUntil
	}
	return false, 0
}

// SaveMute records until when a chat is muted (0 not muted, MutedForever) and reports a change.
func (s *HistoryStore) SaveMute(ctx context.Context, chatID string, mutedUntil int64) (bool, error) {
	return s.saveSetting(ctx, "muted_until", chatID, mutedUntil)
}

var archivedValues = map[bool]int64{false: 0, true: 1}

// SaveArchived records whether a chat is archived and reports a change.
func (s *HistoryStore) SaveArchived(ctx context.Context, chatID string, archived bool) (bool, error) {
	return s.saveSetting(ctx, "archived", chatID, archivedValues[archived])
}

// saveSetting writes one column of fagulha_chat_settings when it differs from what is stored (a chat
// without a row has the defaults, 0); column always comes from code.
func (s *HistoryStore) saveSetting(ctx context.Context, column, chatID string, value int64) (bool, error) {
	var current int64
	read := `SELECT COALESCE((SELECT ` + column + ` FROM fagulha_chat_settings WHERE chat_id = ?), 0)`
	if err := s.db.QueryRowContext(ctx, read, chatID).Scan(&current); err != nil {
		return false, storeError("ler configuração do chat", err)
	}
	if current == value {
		return false, nil
	}
	write := `INSERT INTO fagulha_chat_settings (chat_id, ` + column + `) VALUES (?1, ?2)
ON CONFLICT (chat_id) DO UPDATE SET ` + column + ` = excluded.` + column
	if _, err := s.db.ExecContext(ctx, write, chatID, value); err != nil {
		return false, storeError("salvar configuração do chat", err)
	}
	return true, nil
}

// mergeSteps move one chat into another; ?1 is the chat that goes away, ?2 the one that stays. A
// message both have stays as the target has it. The counters add up and the newest last message wins.
var mergeSteps = []string{
	`INSERT INTO fagulha_chats (id, title, kind, title_fallback)
SELECT ?2, title, kind, title_fallback FROM fagulha_chats WHERE id = ?1
ON CONFLICT (id) DO NOTHING`,
	`UPDATE fagulha_chats AS target SET
	unread = target.unread + source.unread,
	last_message_id = CASE WHEN source.last_timestamp > target.last_timestamp THEN source.last_message_id ELSE target.last_message_id END,
	last_timestamp = MAX(source.last_timestamp, target.last_timestamp)
FROM fagulha_chats AS source WHERE target.id = ?2 AND source.id = ?1`,
	`UPDATE OR IGNORE fagulha_messages SET chat_id = ?2 WHERE chat_id = ?1`,
	`DELETE FROM fagulha_messages WHERE chat_id = ?1`,
	`INSERT INTO fagulha_chat_settings (chat_id, muted_until, archived)
SELECT ?2, muted_until, archived FROM fagulha_chat_settings WHERE chat_id = ?1
ON CONFLICT (chat_id) DO NOTHING`,
	`DELETE FROM fagulha_chat_settings WHERE chat_id = ?1`,
	`DELETE FROM fagulha_chats WHERE id = ?1`,
}

// MergeChat moves the history of fromID into intoID (created when missing) and removes fromID.
func (s *HistoryStore) MergeChat(ctx context.Context, fromID, intoID string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return storeError("abrir transação de junção", err)
	}
	defer func() { _ = tx.Rollback() }()
	for _, step := range mergeSteps {
		if _, err := tx.ExecContext(ctx, step, fromID, intoID); err != nil {
			return storeError("juntar chat "+fromID, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return storeError("confirmar junção de chat", err)
	}
	return nil
}

// Clear wipes the local history, used when the account logs out.
func (s *HistoryStore) Clear(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return storeError("abrir transação de limpeza", err)
	}
	defer func() { _ = tx.Rollback() }()
	for _, table := range []string{"fagulha_messages", "fagulha_chats", "fagulha_chat_settings"} {
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+table); err != nil {
			return storeError("limpar "+table, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return storeError("confirmar limpeza", err)
	}
	return nil
}

func storeError(action string, err error) error {
	log.Printf("[STORE] erro ao %s: %v", action, err)
	return fmt.Errorf("erro ao %s: %w", action, err)
}
