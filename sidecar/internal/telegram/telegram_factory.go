package telegram

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"path/filepath"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/database"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/files"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

const databaseFile = "fagulha.db"

// clientFactories picks the client by whether the API credentials are present.
var clientFactories = map[bool]func(context.Context, *sql.DB, Credentials) (Client, error){
	true: func(ctx context.Context, db *sql.DB, credentials Credentials) (Client, error) {
		return newGotdClient(ctx, db, credentials)
	},
	false: func(_ context.Context, db *sql.DB, _ Credentials) (Client, error) {
		log.Printf("[SERVICE] Telegram sem TELEGRAM_API_ID/TELEGRAM_API_HASH: só o histórico local fica disponível")
		return newUnconfiguredClient(db), nil
	},
}

// NewTelegramProvider opens <dataDir>/telegram/fagulha.db (gotd session, access hashes and local
// history in the same file). Nothing is dialed until "connect" or "login.phone".
func NewTelegramProvider(ctx context.Context, dataDir string, credentials Credentials, emitter domain.Emitter) (*TelegramProvider, error) {
	db, err := database.Open(ctx, filepath.Join(dataDir, providerName, databaseFile))
	if err != nil {
		return nil, fmt.Errorf("erro ao abrir dados do Telegram: %w", err)
	}
	store := history.NewHistoryStore(db)
	if err := store.Migrate(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("erro ao preparar histórico do Telegram: %w", err)
	}
	client, err := clientFactories[credentials.IsComplete()](ctx, db, credentials)
	if err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("erro ao preparar cliente do Telegram: %w", err)
	}
	folder := filepath.Join(dataDir, providerName)
	log.Printf("[SERVICE] Telegram pronto em %s", folder)
	chats := chat.NewChatService(store, emitter, providerName, files.NewLayout(folder))
	p := newTelegramProvider(client, chats, emitter)
	p.RenameUntitled(ctx)
	return p, nil
}
