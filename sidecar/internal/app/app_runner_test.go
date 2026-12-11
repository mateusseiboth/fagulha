package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/app"
)

type line struct {
	ID     string          `json:"id"`
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Code string `json:"code"`
	} `json:"error"`
}

func run(t *testing.T, cfg app.Config, input string) map[string]line {
	t.Helper()
	var out bytes.Buffer
	if err := app.Run(context.Background(), cfg, strings.NewReader(input), &out); err != nil {
		t.Fatalf("erro ao rodar: %v", err)
	}
	byID := map[string]line{}
	for _, raw := range strings.Split(strings.TrimSpace(out.String()), "\n") {
		var parsed line
		if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
			t.Fatalf("saída não é JSON Lines: %q", raw)
		}
		if parsed.ID != "" {
			byID[parsed.ID] = parsed
		}
	}
	return byID
}

func TestRunWithoutFlagsAnswersProviderDisabledAndTouchesNoFile(t *testing.T) {
	dataDir := t.TempDir()

	got := run(t, app.Config{DataDir: dataDir}, `{"id":"1","method":"whatsapp.status"}`+"\n"+`{"id":"2","method":"telegram.chats.list"}`+"\n")

	if got["1"].Error == nil || got["1"].Error.Code != "provider_disabled" || got["2"].Error.Code != "provider_disabled" {
		t.Fatalf("esperava provider_disabled: %+v", got)
	}
	entries, _ := os.ReadDir(dataDir)
	if len(entries) != 0 {
		t.Fatalf("provider desligado não cria arquivo: %v", entries)
	}
}

func TestRunWithWhatsAppAnswersDisconnectedStatus(t *testing.T) {
	dataDir := t.TempDir()

	got := run(t, app.Config{DataDir: dataDir, WhatsApp: true}, `{"id":"1","method":"whatsapp.status"}`+"\n")

	if string(got["1"].Result) != `{"state":"disconnected"}` {
		t.Fatalf("status inesperado: %s", got["1"].Result)
	}
	if _, err := os.Stat(dataDir + "/telegram"); !os.IsNotExist(err) {
		t.Fatal("Telegram desligado não cria pasta")
	}
}

func TestRunWithTelegramAnswersDisconnectedStatus(t *testing.T) {
	got := run(t, app.Config{DataDir: t.TempDir(), Telegram: true}, `{"id":"1","method":"telegram.status"}`+"\n")

	if string(got["1"].Result) != `{"state":"disconnected"}` {
		t.Fatalf("status inesperado: %s", got["1"].Result)
	}
}

func TestRunAnswersUnknownMethod(t *testing.T) {
	got := run(t, app.Config{DataDir: t.TempDir()}, `{"id":"1","method":"signal.status"}`+"\n")

	if got["1"].Error == nil || got["1"].Error.Code != "unknown_method" {
		t.Fatalf("esperava unknown_method: %+v", got["1"])
	}
}

func TestRunIsolatesProviderThatFailsToOpen(t *testing.T) {
	dataDir := t.TempDir()
	if err := os.WriteFile(dataDir+"/whatsapp", []byte("arquivo no lugar da pasta"), 0o600); err != nil {
		t.Fatalf("erro ao preparar teste: %v", err)
	}

	got := run(t, app.Config{DataDir: dataDir, WhatsApp: true, Telegram: true},
		`{"id":"1","method":"whatsapp.status"}`+"\n"+`{"id":"2","method":"telegram.status"}`+"\n")

	if got["1"].Error == nil || got["1"].Error.Code != "internal" {
		t.Fatalf("WhatsApp quebrado responde internal: %+v", got["1"])
	}
	if string(got["2"].Result) != `{"state":"disconnected"}` {
		t.Fatalf("Telegram continua funcionando: %+v", got["2"])
	}
}
