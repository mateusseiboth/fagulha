// Package app parses the command line and wires providers, router and the JSON Lines server.
package app

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"strconv"

	"github.com/mateusseiboth/fagulha/sidecar/internal/telegram"
)

type Config struct {
	DataDir             string
	WhatsApp            bool
	Telegram            bool
	TelegramCredentials telegram.Credentials
}

// ParseConfig reads the flags of the contract and the Telegram credentials from the environment.
func ParseConfig(args []string, getenv func(string) string) (Config, error) {
	var cfg Config
	flags := flag.NewFlagSet("fagulha-sidecar", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	flags.StringVar(&cfg.DataDir, "data-dir", "", "pasta raiz dos dados locais")
	flags.BoolVar(&cfg.WhatsApp, "whatsapp", false, "liga o WhatsApp")
	flags.BoolVar(&cfg.Telegram, "telegram", false, "liga o Telegram")
	if err := flags.Parse(args); err != nil {
		return Config{}, fmt.Errorf("erro ao ler argumentos: %w", err)
	}
	if cfg.DataDir == "" {
		return Config{}, errors.New("informe --data-dir <pasta>")
	}
	cfg.TelegramCredentials = readTelegramCredentials(getenv)
	return cfg, nil
}

func readTelegramCredentials(getenv func(string) string) telegram.Credentials {
	rawID := getenv("TELEGRAM_API_ID")
	apiID, err := strconv.Atoi(rawID)
	if err != nil && rawID != "" {
		log.Printf("[ERROR] TELEGRAM_API_ID inválido, use só números: %v", err)
	}
	return telegram.Credentials{APIID: apiID, APIHash: getenv("TELEGRAM_API_HASH")}
}
