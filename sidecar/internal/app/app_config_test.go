package app_test

import (
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/app"
	"github.com/mateusseiboth/fagulha/sidecar/internal/telegram"
)

func env(values map[string]string) func(string) string {
	return func(key string) string { return values[key] }
}

func TestParseConfigReadsFlagsAndEnvironment(t *testing.T) {
	cfg, err := app.ParseConfig(
		[]string{"--data-dir", "/tmp/fagulha", "--whatsapp", "--telegram"},
		env(map[string]string{"TELEGRAM_API_ID": "123", "TELEGRAM_API_HASH": "abc"}),
	)

	want := app.Config{
		DataDir: "/tmp/fagulha", WhatsApp: true, Telegram: true,
		TelegramCredentials: telegram.Credentials{APIID: 123, APIHash: "abc"},
	}
	if err != nil || cfg != want {
		t.Fatalf("config inesperada: %+v (%v)", cfg, err)
	}
}

func TestParseConfigProvidersAreOffByDefault(t *testing.T) {
	cfg, err := app.ParseConfig([]string{"--data-dir=/tmp/x"}, env(nil))

	if err != nil || cfg.WhatsApp || cfg.Telegram {
		t.Fatalf("providers deveriam vir desligados: %+v (%v)", cfg, err)
	}
}

func TestParseConfigRequiresDataDir(t *testing.T) {
	if _, err := app.ParseConfig([]string{"--whatsapp"}, env(nil)); err == nil {
		t.Fatal("--data-dir é obrigatório")
	}
}

func TestParseConfigRejectsUnknownFlag(t *testing.T) {
	if _, err := app.ParseConfig([]string{"--data-dir", "x", "--signal"}, env(nil)); err == nil {
		t.Fatal("flag desconhecida precisa falhar")
	}
}

func TestParseConfigIgnoresInvalidTelegramID(t *testing.T) {
	cfg, err := app.ParseConfig([]string{"--data-dir", "x", "--telegram"}, env(map[string]string{
		"TELEGRAM_API_ID": "abc", "TELEGRAM_API_HASH": "hash",
	}))

	if err != nil || cfg.TelegramCredentials.IsComplete() {
		t.Fatalf("id inválido deixa credenciais incompletas: %+v (%v)", cfg, err)
	}
}
