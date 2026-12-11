package telegram

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"

	"github.com/gotd/td/session"
)

// sessionStore keeps the gotd session blob in the Telegram SQLite file instead of a loose JSON file.
// It implements session.Storage.
type sessionStore struct {
	db *sql.DB
}

func newSessionStoreFromDB(db *sql.DB) *sessionStore {
	return &sessionStore{db: db}
}

func (s *sessionStore) Migrate(ctx context.Context) error {
	const schema = `CREATE TABLE IF NOT EXISTS fagulha_telegram_session (
	id   INTEGER PRIMARY KEY CHECK (id = 1),
	data BLOB NOT NULL
)`
	if _, err := s.db.ExecContext(ctx, schema); err != nil {
		return storeError("migrar sessão do Telegram", err)
	}
	return nil
}

func (s *sessionStore) LoadSession(ctx context.Context) ([]byte, error) {
	var data []byte
	err := s.db.QueryRowContext(ctx, `SELECT data FROM fagulha_telegram_session WHERE id = 1`).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, session.ErrNotFound
	}
	if err != nil {
		return nil, storeError("ler sessão do Telegram", err)
	}
	return data, nil
}

func (s *sessionStore) StoreSession(ctx context.Context, data []byte) error {
	const query = `INSERT INTO fagulha_telegram_session (id, data) VALUES (1, ?)
ON CONFLICT (id) DO UPDATE SET data = excluded.data`
	if _, err := s.db.ExecContext(ctx, query, data); err != nil {
		return storeError("salvar sessão do Telegram", err)
	}
	return nil
}

func (s *sessionStore) HasSession(ctx context.Context) (bool, error) {
	_, err := s.LoadSession(ctx)
	if errors.Is(err, session.ErrNotFound) {
		return false, nil
	}
	return err == nil, err
}

func (s *sessionStore) Clear(ctx context.Context) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM fagulha_telegram_session`); err != nil {
		return storeError("apagar sessão do Telegram", err)
	}
	return nil
}

func storeError(action string, err error) error {
	log.Printf("[STORE] erro ao %s: %v", action, err)
	return fmt.Errorf("erro ao %s: %w", action, err)
}
