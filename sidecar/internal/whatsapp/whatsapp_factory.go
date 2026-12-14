package whatsapp

import (
	"context"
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

// NewWhatsAppProvider opens <dataDir>/whatsapp/fagulha.db (whatsmeow session and local history in the
// same file) and wires the real whatsmeow client. Nothing is dialed until "connect".
func NewWhatsAppProvider(ctx context.Context, dataDir string, emitter domain.Emitter) (*WhatsAppProvider, error) {
	db, err := database.Open(ctx, filepath.Join(dataDir, providerName, databaseFile))
	if err != nil {
		return nil, fmt.Errorf("erro ao abrir dados do WhatsApp: %w", err)
	}
	store := history.NewHistoryStore(db)
	if err := store.Migrate(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("erro ao preparar histórico do WhatsApp: %w", err)
	}
	client, err := newWhatsmeowClient(ctx, db)
	if err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("erro ao preparar cliente do WhatsApp: %w", err)
	}
	folder := filepath.Join(dataDir, providerName)
	log.Printf("[SERVICE] WhatsApp pronto em %s", folder)
	chats := chat.NewChatService(store, emitter, providerName, files.NewLayout(folder))
	p := newWhatsAppProvider(client, chats, emitter)
	p.MergeAliasedChats(ctx)
	p.RenameUntitled(ctx)
	return p, nil
}
