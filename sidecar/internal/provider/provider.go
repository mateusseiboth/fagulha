// Package provider defines the contract every messaging provider implements and routes requests to them.
package provider

import (
	"context"
	"encoding/json"
	"fmt"
)

// Provider handles every method under its prefix ("whatsapp", "telegram").
type Provider interface {
	Name() string
	Handle(ctx context.Context, method string, params json.RawMessage) (any, error)
	Close() error
}

// Handler serves one method; params is the raw "params" object of the request.
type Handler func(ctx context.Context, params json.RawMessage) (any, error)

// HandlerMap is the strategy map a provider dispatches on, keyed by the method without the prefix.
type HandlerMap map[string]Handler

func (h HandlerMap) Handle(ctx context.Context, method string, params json.RawMessage) (any, error) {
	handler, found := h[method]
	if !found {
		return nil, unknownMethod()
	}
	result, err := handler(ctx, params)
	if err != nil {
		return nil, fmt.Errorf("erro ao executar %s: %w", method, err)
	}
	return result, nil
}

// Merge returns a new map with the entries of both maps; entries of other win.
func (h HandlerMap) Merge(other HandlerMap) HandlerMap {
	merged := make(HandlerMap, len(h)+len(other))
	for method, handler := range h {
		merged[method] = handler
	}
	for method, handler := range other {
		merged[method] = handler
	}
	return merged
}

var displayNames = map[string]string{
	"whatsapp": "WhatsApp",
	"telegram": "Telegram",
}

// DisplayName is the name shown on screen for a provider prefix.
func DisplayName(name string) string {
	label, found := displayNames[name]
	if !found {
		return name
	}
	return label
}
