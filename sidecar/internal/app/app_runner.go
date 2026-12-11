package app

import (
	"context"
	"fmt"
	"io"
	"log"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
	"github.com/mateusseiboth/fagulha/sidecar/internal/server"
	"github.com/mateusseiboth/fagulha/sidecar/internal/telegram"
	"github.com/mateusseiboth/fagulha/sidecar/internal/whatsapp"
)

type providerFactory struct {
	name    string
	enabled func(Config) bool
	build   func(context.Context, Config, domain.Emitter) (provider.Provider, error)
}

var providerFactories = []providerFactory{
	{
		name:    "whatsapp",
		enabled: func(cfg Config) bool { return cfg.WhatsApp },
		build: func(ctx context.Context, cfg Config, emitter domain.Emitter) (provider.Provider, error) {
			return whatsapp.NewWhatsAppProvider(ctx, cfg.DataDir, emitter)
		},
	},
	{
		name:    "telegram",
		enabled: func(cfg Config) bool { return cfg.Telegram },
		build: func(ctx context.Context, cfg Config, emitter domain.Emitter) (provider.Provider, error) {
			return telegram.NewTelegramProvider(ctx, cfg.DataDir, cfg.TelegramCredentials, emitter)
		},
	},
}

// Run serves requests from input until it ends or ctx is cancelled, then closes every provider.
func Run(ctx context.Context, cfg Config, input io.Reader, output io.Writer) error {
	writer := protocol.NewWriter(output)
	router := provider.NewRouter(buildProviders(ctx, cfg, writer)...)
	defer router.Close()
	served := make(chan error, 1)
	go func() { served <- server.NewJSONLinesServer(router, writer).Serve(ctx, input) }()
	select {
	case err := <-served:
		return wrapServeError(err)
	case <-ctx.Done():
		return nil
	}
}

func wrapServeError(err error) error {
	if err != nil {
		return fmt.Errorf("erro ao atender a UI: %w", err)
	}
	return nil
}

func buildProviders(ctx context.Context, cfg Config, emitter domain.Emitter) []provider.Provider {
	providers := make([]provider.Provider, 0, len(providerFactories))
	for _, factory := range providerFactories {
		providers = append(providers, buildProvider(ctx, cfg, emitter, factory))
	}
	return providers
}

// buildProvider never fails the whole process: a provider that cannot open its data answers
// "internal" while the other one keeps working.
func buildProvider(ctx context.Context, cfg Config, emitter domain.Emitter, factory providerFactory) provider.Provider {
	if !factory.enabled(cfg) {
		return provider.NewDisabledProvider(factory.name)
	}
	built, err := factory.build(ctx, cfg, emitter)
	if err != nil {
		log.Printf("[ERROR] erro ao iniciar %s: %v", factory.name, err)
		return provider.NewBrokenProvider(factory.name)
	}
	return built
}
