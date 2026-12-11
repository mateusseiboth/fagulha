package telegram_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/telegram"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

func TestNewTelegramProviderOpensOwnDatabaseWithoutConnecting(t *testing.T) {
	dataDir := t.TempDir()
	credentials := telegram.Credentials{APIID: 123, APIHash: "abc"}

	p, err := telegram.NewTelegramProvider(context.Background(), dataDir, credentials, &testkit.RecordingEmitter{})
	if err != nil {
		t.Fatalf("erro ao criar provider: %v", err)
	}
	defer func() { _ = p.Close() }()

	if _, err := os.Stat(filepath.Join(dataDir, "telegram", "fagulha.db")); err != nil {
		t.Fatalf("banco do Telegram não criado: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dataDir, "whatsapp")); !os.IsNotExist(err) {
		t.Fatal("Telegram não pode tocar na pasta do WhatsApp")
	}
	status, _ := p.Handle(context.Background(), "status", nil)
	if status.(domain.ProviderStatus).State != domain.StateDisconnected {
		t.Fatalf("status inesperado: %+v", status)
	}
	_, err = p.Handle(context.Background(), "connect", nil)
	testkit.AssertCode(t, err, protocol.CodeAuthRequired)
}

func TestNewTelegramProviderWithoutCredentialsStillServesHistory(t *testing.T) {
	p, err := telegram.NewTelegramProvider(context.Background(), t.TempDir(), telegram.Credentials{}, &testkit.RecordingEmitter{})
	if err != nil {
		t.Fatalf("erro ao criar provider: %v", err)
	}
	defer func() { _ = p.Close() }()

	chats, err := p.Handle(context.Background(), "chats.list", nil)
	if err != nil || len(chats.([]domain.Chat)) != 0 {
		t.Fatalf("lista local precisa funcionar: %v %v", chats, err)
	}
	_, err = p.Handle(context.Background(), "login.phone", json.RawMessage(`{"phone":"+5511999999999"}`))
	testkit.AssertCode(t, err, protocol.CodeAuthRequired)
}
