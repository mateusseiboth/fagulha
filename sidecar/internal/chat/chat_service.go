// Package chat holds the history rules both providers share: what counts as unread, which events go
// out and how a page of messages is validated.
package chat

import (
	"context"
	"errors"
	"fmt"
	"log"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

const (
	defaultPageSize = 50
	maxPageSize     = 200
)

type ListMessagesParams struct {
	ChatID string `json:"chatId"`
	Before string `json:"before"`
	Limit  int    `json:"limit"`
}

type ChatService struct {
	store   *history.HistoryStore
	emitter domain.Emitter
	prefix  string
}

// NewChatService binds the store to one provider; prefix names its events ("whatsapp.chat").
func NewChatService(store *history.HistoryStore, emitter domain.Emitter, prefix string) *ChatService {
	return &ChatService{store: store, emitter: emitter, prefix: prefix}
}

func (s *ChatService) ListChats(ctx context.Context) ([]domain.Chat, error) {
	chats, err := s.store.ListChats(ctx)
	if err != nil {
		return nil, serviceError("listar chats", err)
	}
	return chats, nil
}

func (s *ChatService) ListMessages(ctx context.Context, params ListMessagesParams) ([]domain.Message, error) {
	if params.ChatID == "" || params.Limit < 0 {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Conversa ou quantidade inválida.")
	}
	messages, err := s.store.ListMessages(ctx, params.ChatID, params.Before, ResolvePageSize(params.Limit))
	if errors.Is(err, history.ErrNotFound) {
		return nil, messageNotFound(err)
	}
	if err != nil {
		return nil, serviceError("listar mensagens", err)
	}
	return messages, nil
}

// ResolvePageSize applies the default and the ceiling to the requested page size.
func ResolvePageSize(limit int) int {
	if limit == 0 {
		return defaultPageSize
	}
	return min(limit, maxPageSize)
}

func (s *ChatService) FindMessage(ctx context.Context, chatID, id string) (domain.Message, error) {
	msg, err := s.store.FindMessage(ctx, chatID, id)
	if errors.Is(err, history.ErrNotFound) {
		return msg, messageNotFound(err)
	}
	if err != nil {
		return msg, serviceError("ler mensagem", err)
	}
	return msg, nil
}

// ReceiveMessage records a message that arrived from the network (another person or another device
// of the same account) and tells the UI. A repeated delivery does not count as unread twice.
func (s *ChatService) ReceiveMessage(ctx context.Context, info history.ChatInfo, msg domain.Message) error {
	_, findErr := s.store.FindMessage(ctx, msg.ChatID, msg.ID)
	alreadyKnown := findErr == nil
	if err := s.saveWithChat(ctx, info, msg, countUnread(msg, alreadyKnown)); err != nil {
		return err
	}
	s.emitter.Emit(s.prefix+".message", msg)
	return s.emitChat(ctx, msg.ChatID)
}

func countUnread(msg domain.Message, alreadyKnown bool) int {
	if msg.FromMe || alreadyKnown {
		return 0
	}
	return 1
}

// RecordSent stores a message sent by this app. The message itself goes back in the response, so
// only the chat event is emitted.
func (s *ChatService) RecordSent(ctx context.Context, info history.ChatInfo, msg domain.Message) error {
	if err := s.saveWithChat(ctx, info, msg, 0); err != nil {
		return err
	}
	return s.emitChat(ctx, msg.ChatID)
}

// ImportChat stores a batch from a history sync and trusts the unread count of the server.
func (s *ChatService) ImportChat(ctx context.Context, info history.ChatInfo, unread int, msgs []domain.Message) error {
	if err := s.store.SaveChat(ctx, info); err != nil {
		return serviceError("salvar chat importado", err)
	}
	for _, msg := range msgs {
		if err := s.saveAndTouch(ctx, msg, 0); err != nil {
			return err
		}
	}
	if err := s.store.SetUnread(ctx, info.ID, unread); err != nil {
		return serviceError("salvar não lidas importadas", err)
	}
	return s.emitChat(ctx, info.ID)
}

// SaveHistory stores older messages fetched on demand. They never change the last message or the
// unread counter, so no event is emitted.
func (s *ChatService) SaveHistory(ctx context.Context, msgs []domain.Message) error {
	for _, msg := range msgs {
		if err := s.store.SaveMessage(ctx, msg); err != nil {
			return serviceError("salvar histórico antigo", err)
		}
	}
	return nil
}

func (s *ChatService) MarkRead(ctx context.Context, chatID string) error {
	err := s.store.SetUnread(ctx, chatID, 0)
	if errors.Is(err, history.ErrNotFound) {
		return protocol.NewError(protocol.CodeNotFound, "Conversa não encontrada. Atualize a lista.")
	}
	if err != nil {
		return serviceError("marcar como lido", err)
	}
	return s.emitChat(ctx, chatID)
}

func (s *ChatService) Clear(ctx context.Context) error {
	if err := s.store.Clear(ctx); err != nil {
		return serviceError("limpar histórico", err)
	}
	return nil
}

func (s *ChatService) saveWithChat(ctx context.Context, info history.ChatInfo, msg domain.Message, unread int) error {
	if err := s.store.SaveChat(ctx, info); err != nil {
		return serviceError("salvar chat", err)
	}
	return s.saveAndTouch(ctx, msg, unread)
}

func (s *ChatService) saveAndTouch(ctx context.Context, msg domain.Message, unread int) error {
	if err := s.store.SaveMessage(ctx, msg); err != nil {
		return serviceError("salvar mensagem", err)
	}
	if err := s.store.TouchChat(ctx, msg.ChatID, msg.ID, msg.Timestamp, unread); err != nil {
		return serviceError("atualizar chat", err)
	}
	return nil
}

func (s *ChatService) emitChat(ctx context.Context, chatID string) error {
	updated, err := s.store.FindChat(ctx, chatID)
	if err != nil {
		return serviceError("ler chat atualizado", err)
	}
	s.emitter.Emit(s.prefix+".chat", updated)
	return nil
}

func messageNotFound(err error) error {
	return fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeNotFound, "Mensagem não encontrada. Atualize a conversa."), err)
}

func serviceError(action string, err error) error {
	log.Printf("[SERVICE] erro ao %s: %v", action, err)
	return fmt.Errorf("erro ao %s: %w", action, err)
}
