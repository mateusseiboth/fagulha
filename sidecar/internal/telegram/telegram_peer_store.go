package telegram

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/mateusseiboth/fagulha/sidecar/internal/database"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// peerRecord is what is needed to address a chat again: Telegram requires the access hash of users
// and channels on every call. PhotoID is the current profile photo, 0 when there is none.
type peerRecord struct {
	ChatID     string
	Kind       domain.ChatKind
	AccessHash int64
	PhotoID    int64
}

type peerStore struct {
	db *sql.DB
}

func newPeerStoreFromDB(db *sql.DB) *peerStore {
	return &peerStore{db: db}
}

func (s *peerStore) Migrate(ctx context.Context) error {
	const schema = `CREATE TABLE IF NOT EXISTS fagulha_telegram_peers (
	chat_id     TEXT PRIMARY KEY,
	kind        TEXT NOT NULL,
	access_hash INTEGER NOT NULL
)`
	if _, err := s.db.ExecContext(ctx, schema); err != nil {
		return storeError("migrar contatos do Telegram", err)
	}
	// photo_id came after the first release; the table already holds the access hashes of real users.
	if err := database.AddColumnWhenMissing(ctx, s.db, "fagulha_telegram_peers", "photo_id", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		return storeError("migrar contatos do Telegram", err)
	}
	return nil
}

func (s *peerStore) Save(ctx context.Context, peer peerRecord) error {
	const query = `INSERT INTO fagulha_telegram_peers (chat_id, kind, access_hash, photo_id) VALUES (?, ?, ?, ?)
ON CONFLICT (chat_id) DO UPDATE SET kind = excluded.kind, access_hash = excluded.access_hash, photo_id = excluded.photo_id`
	if _, err := s.db.ExecContext(ctx, query, peer.ChatID, string(peer.Kind), peer.AccessHash, peer.PhotoID); err != nil {
		return storeError("salvar contato do Telegram", err)
	}
	return nil
}

func (s *peerStore) Find(ctx context.Context, chatID string) (peerRecord, error) {
	peer := peerRecord{ChatID: chatID}
	const query = `SELECT kind, access_hash, photo_id FROM fagulha_telegram_peers WHERE chat_id = ?`
	err := s.db.QueryRowContext(ctx, query, chatID).Scan(&peer.Kind, &peer.AccessHash, &peer.PhotoID)
	if errors.Is(err, sql.ErrNoRows) {
		return peer, fmt.Errorf("chat %s: %w", chatID, ErrUnknownChat)
	}
	if err != nil {
		return peer, storeError("ler contato do Telegram", err)
	}
	return peer, nil
}

func (s *peerStore) Clear(ctx context.Context) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM fagulha_telegram_peers`); err != nil {
		return storeError("apagar contatos do Telegram", err)
	}
	return nil
}
