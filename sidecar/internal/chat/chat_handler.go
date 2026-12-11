package chat

import (
	"context"
	"encoding/json"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

// NewChatHandlers serves the read-only methods that work the same on every provider, even offline.
func NewChatHandlers(service *ChatService) provider.HandlerMap {
	return provider.HandlerMap{
		"chats.list": func(ctx context.Context, _ json.RawMessage) (any, error) {
			return service.ListChats(ctx)
		},
		"messages.list": func(ctx context.Context, raw json.RawMessage) (any, error) {
			params, err := protocol.DecodeParams[ListMessagesParams](raw)
			if err != nil {
				return nil, err
			}
			return service.ListMessages(ctx, params)
		},
	}
}
