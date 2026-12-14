package whatsapp

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

// errNoMediaSource: the message arrived before this version or has no file, so there is nothing to
// download it with.
var errNoMediaSource = errors.New("mensagem sem dados de download")

// mediaStore keeps, per message, the media part of the WhatsApp protobuf: url, direct path and keys.
// whatsmeow keeps no messages, and the file can only be downloaded with them.
type mediaStore struct {
	db *sql.DB
}

func newMediaStore(db *sql.DB) *mediaStore {
	return &mediaStore{db: db}
}

func (s *mediaStore) Migrate(ctx context.Context) error {
	const schema = `CREATE TABLE IF NOT EXISTS fagulha_whatsapp_media (
	chat_id    TEXT NOT NULL,
	message_id TEXT NOT NULL,
	message    BLOB NOT NULL,
	PRIMARY KEY (chat_id, message_id)
)`
	if _, err := s.db.ExecContext(ctx, schema); err != nil {
		return storeError("migrar dados de mídia do WhatsApp", err)
	}
	return nil
}

// Save keeps the media part of msg; a message without file is ignored.
func (s *mediaStore) Save(ctx context.Context, chatID, messageID string, msg *waE2E.Message) error {
	media, found := onlyMediaOf(msg)
	if !found {
		return nil
	}
	raw, err := proto.Marshal(media)
	if err != nil {
		return fmt.Errorf("erro ao serializar mídia %s: %w", messageID, err)
	}
	const query = `INSERT INTO fagulha_whatsapp_media (chat_id, message_id, message) VALUES (?, ?, ?)
ON CONFLICT (chat_id, message_id) DO UPDATE SET message = excluded.message`
	if _, err := s.db.ExecContext(ctx, query, chatID, messageID, raw); err != nil {
		return storeError("salvar dados de mídia do WhatsApp", err)
	}
	return nil
}

func (s *mediaStore) Find(ctx context.Context, chatID, messageID string) (*waE2E.Message, error) {
	var raw []byte
	const query = `SELECT message FROM fagulha_whatsapp_media WHERE chat_id = ? AND message_id = ?`
	err := s.db.QueryRowContext(ctx, query, chatID, messageID).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("mensagem %s: %w", messageID, errNoMediaSource)
	}
	if err != nil {
		return nil, storeError("ler dados de mídia do WhatsApp", err)
	}
	msg := &waE2E.Message{}
	if err := proto.Unmarshal(raw, msg); err != nil {
		return nil, fmt.Errorf("erro ao ler mídia %s: %w", messageID, err)
	}
	return msg, nil
}

// MoveChat brings the download data of a merged chat along; what the target already has stays.
func (s *mediaStore) MoveChat(ctx context.Context, fromID, intoID string) error {
	const move = `UPDATE OR IGNORE fagulha_whatsapp_media SET chat_id = ?2 WHERE chat_id = ?1`
	const drop = `DELETE FROM fagulha_whatsapp_media WHERE chat_id = ?1`
	for _, query := range []string{move, drop} {
		if _, err := s.db.ExecContext(ctx, query, fromID, intoID); err != nil {
			return storeError("mover dados de mídia do WhatsApp", err)
		}
	}
	return nil
}

func (s *mediaStore) Clear(ctx context.Context) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM fagulha_whatsapp_media`); err != nil {
		return storeError("apagar dados de mídia do WhatsApp", err)
	}
	return nil
}

func storeError(action string, err error) error {
	log.Printf("[STORE] erro ao %s: %v", action, err)
	return fmt.Errorf("erro ao %s: %w", action, err)
}
