package whatsapp_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
	"github.com/mateusseiboth/fagulha/sidecar/internal/whatsapp"
)

func TestNewWhatsAppProviderOpensOwnDatabaseWithoutConnecting(t *testing.T) {
	dataDir := t.TempDir()

	p, err := whatsapp.NewWhatsAppProvider(context.Background(), dataDir, &testkit.RecordingEmitter{})
	if err != nil {
		t.Fatalf("erro ao criar provider: %v", err)
	}
	defer func() { _ = p.Close() }()

	if _, err := os.Stat(filepath.Join(dataDir, "whatsapp", "fagulha.db")); err != nil {
		t.Fatalf("banco do WhatsApp não criado: %v", err)
	}
	status, err := p.Handle(context.Background(), "status", nil)
	if err != nil || status.(domain.ProviderStatus).State != domain.StateDisconnected {
		t.Fatalf("status inesperado: %+v (%v)", status, err)
	}
	if _, err := os.Stat(filepath.Join(dataDir, "telegram")); !os.IsNotExist(err) {
		t.Fatal("WhatsApp não pode tocar na pasta do Telegram")
	}
}

func TestNewWhatsAppProviderReopensExistingDatabase(t *testing.T) {
	dataDir := t.TempDir()
	first, err := whatsapp.NewWhatsAppProvider(context.Background(), dataDir, &testkit.RecordingEmitter{})
	if err != nil {
		t.Fatalf("erro ao criar provider: %v", err)
	}
	_ = first.Close()

	second, err := whatsapp.NewWhatsAppProvider(context.Background(), dataDir, &testkit.RecordingEmitter{})
	if err != nil {
		t.Fatalf("erro ao reabrir provider: %v", err)
	}
	_ = second.Close()
}
