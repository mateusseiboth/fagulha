package telegram

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// peerRecord is what is needed to address a chat again: Telegram requires the access hash of users
// and channels on every call.
type peerRecord struct {
	ChatID     string
	Kind       domain.ChatKind
	AccessHash int64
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
	return nil
}

func (s *peerStore) Save(ctx context.Context, peer peerRecord) error {
	const query = `INSERT INTO fagulha_telegram_peers (chat_id, kind, access_hash) VALUES (?, ?, ?)
ON CONFLICT (chat_id) DO UPDATE SET kind = excluded.kind, access_hash = excluded.access_hash`
	if _, err := s.db.ExecContext(ctx, query, peer.ChatID, string(peer.Kind), peer.AccessHash); err != nil {
		return storeError("salvar contato do Telegram", err)
	}
	return nil
}

func (s *peerStore) Find(ctx context.Context, chatID string) (peerRecord, error) {
	peer := peerRecord{ChatID: chatID}
	const query = `SELECT kind, access_hash FROM fagulha_telegram_peers WHERE chat_id = ?`
	err := s.db.QueryRowContext(ctx, query, chatID).Scan(&peer.Kind, &peer.AccessHash)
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
