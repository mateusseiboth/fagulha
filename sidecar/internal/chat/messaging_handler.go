package chat

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

// Messenger is the network side of sending and acknowledging; each provider client implements it.
type Messenger interface {
	SendText(ctx context.Context, text OutgoingText) (SentMessage, error)
	MarkRead(ctx context.Context, msg domain.Message) error
}

type OutgoingText struct {
	ChatID  string
	Text    string
	ReplyTo *domain.Message
}

type SentMessage struct {
	ID        string
	Timestamp int64
	SenderID  string
	ChatKind  domain.ChatKind
}

// MessagingConfig binds the shared send/markRead handlers to one provider.
type MessagingConfig struct {
	Service          *ChatService
	Messenger        Messenger
	RequireConnected func() error
	AccountName      func() string
}

type sendParams struct {
	ChatID    string `json:"chatId"`
	Text      string `json:"text"`
	ReplyToID string `json:"replyToId"`
}

type markReadParams struct {
	ChatID    string `json:"chatId"`
	MessageID string `json:"messageId"`
}

type messagingHandler struct {
	MessagingConfig
}

func NewMessagingHandlers(cfg MessagingConfig) provider.HandlerMap {
	h := &messagingHandler{MessagingConfig: cfg}
	return provider.HandlerMap{
		"messages.send":     h.handleSend,
		"messages.markRead": h.handleMarkRead,
	}
}

func (h *messagingHandler) handleSend(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[sendParams](raw)
	if err != nil {
		return nil, err
	}
	if err := h.RequireConnected(); err != nil {
		return nil, err
	}
	if params.ChatID == "" || strings.TrimSpace(params.Text) == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Escolha a conversa e escreva a mensagem.")
	}
	replyTo, err := h.findReply(ctx, params)
	if err != nil {
		return nil, err
	}
	sent, err := h.Messenger.SendText(ctx, OutgoingText{ChatID: params.ChatID, Text: params.Text, ReplyTo: replyTo})
	if err != nil {
		return nil, provider.Fail("Mensagem não enviada. Tente de novo.", err)
	}
	msg := h.buildSentMessage(params, sent, replyTo)
	if err := h.Service.RecordSent(ctx, history.ChatInfo{ID: params.ChatID, Kind: sent.ChatKind}, msg); err != nil {
		return nil, err
	}
	return msg, nil
}

func (h *messagingHandler) findReply(ctx context.Context, params sendParams) (*domain.Message, error) {
	if params.ReplyToID == "" {
		return nil, nil
	}
	original, err := h.Service.FindMessage(ctx, params.ChatID, params.ReplyToID)
	if err != nil {
		return nil, err
	}
	return &original, nil
}

func (h *messagingHandler) buildSentMessage(params sendParams, sent SentMessage, replyTo *domain.Message) domain.Message {
	return domain.Message{
		ID:         sent.ID,
		ChatID:     params.ChatID,
		SenderID:   sent.SenderID,
		SenderName: h.AccountName(),
		FromMe:     true,
		Timestamp:  sent.Timestamp,
		Text:       params.Text,
		ReplyTo:    buildReplyTo(replyTo),
	}
}

func buildReplyTo(original *domain.Message) *domain.ReplyTo {
	if original == nil {
		return nil
	}
	return &domain.ReplyTo{ID: original.ID, Text: original.Text}
}

func (h *messagingHandler) handleMarkRead(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[markReadParams](raw)
	if err != nil {
		return nil, err
	}
	if err := h.RequireConnected(); err != nil {
		return nil, err
	}
	msg, err := h.Service.FindMessage(ctx, params.ChatID, params.MessageID)
	if err != nil {
		return nil, err
	}
	if err := h.Messenger.MarkRead(ctx, msg); err != nil {
		return nil, provider.Fail("Não foi possível marcar como lida. Tente de novo.", err)
	}
	if err := h.Service.MarkRead(ctx, params.ChatID); err != nil {
		return nil, err
	}
	return struct{}{}, nil
}
