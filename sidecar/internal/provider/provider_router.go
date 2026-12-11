package provider

import (
	"context"
	"log"
	"strings"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

// Router picks the provider by the method prefix ("whatsapp.chats.list" -> whatsapp, "chats.list").
type Router struct {
	providers map[string]Provider
}

func NewRouter(providers ...Provider) *Router {
	byName := make(map[string]Provider, len(providers))
	for _, p := range providers {
		byName[p.Name()] = p
	}
	return &Router{providers: byName}
}

func (r *Router) Dispatch(ctx context.Context, req protocol.Request) (any, error) {
	prefix, method, found := strings.Cut(req.Method, ".")
	if !found {
		return nil, unknownMethod()
	}
	target, known := r.providers[prefix]
	if !known {
		return nil, unknownMethod()
	}
	return target.Handle(ctx, method, req.Params)
}

// Close shuts every provider down, logging failures instead of stopping on the first one.
func (r *Router) Close() {
	for name, p := range r.providers {
		if err := p.Close(); err != nil {
			log.Printf("[ERROR] erro ao fechar provider %s: %v", name, err)
		}
	}
}

func unknownMethod() *protocol.Error {
	return protocol.NewError(protocol.CodeUnknownMethod, "Ação não reconhecida. Atualize o app.")
}
