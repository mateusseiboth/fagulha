// Package chat holds the history rules both providers share: what counts as unread, which events go
// out and how a page of messages is validated.
package chat

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/files"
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

// TitleResolver names a chat again; it returns an empty title when it knows nothing new.
type TitleResolver func(ctx context.Context, chat history.ChatInfo) history.ChatInfo

type ChatService struct {
	// changes serializes read-modify-write of stored messages; network events arrive concurrently.
	changes sync.Mutex
	store   *history.HistoryStore
	emitter domain.Emitter
	prefix  string
	layout  files.Layout
	avatars *files.AvatarStore
}

// NewChatService binds the store to one provider; prefix names its events ("whatsapp.chat") and layout
// is the provider folder where photos and media files go.
func NewChatService(store *history.HistoryStore, emitter domain.Emitter, prefix string, layout files.Layout) *ChatService {
	return &ChatService{
		store:   store,
		emitter: emitter,
		prefix:  prefix,
		layout:  layout,
		avatars: files.NewAvatarStore(layout, time.Now),
	}
}

func (s *ChatService) Layout() files.Layout { return s.layout }

func (s *ChatService) Avatars() *files.AvatarStore { return s.avatars }

func (s *ChatService) ListChats(ctx context.Context) ([]domain.Chat, error) {
	chats, err := s.store.ListChats(ctx)
	if err != nil {
		return nil, serviceError("listar chats", err)
	}
	for i := range chats {
		chats[i].AvatarPath = s.avatars.Find(chats[i].ID)
	}
	return chats, nil
}

// RenameChat applies a newly learned name to a chat already in the history and tells the UI. A chat
// that is not in the history yet is left for the message that will create it.
func (s *ChatService) RenameChat(ctx context.Context, info history.ChatInfo) error {
	changed, err := s.store.RenameChat(ctx, info)
	if errors.Is(err, history.ErrNotFound) {
		return nil
	}
	if err != nil {
		return serviceError("renomear chat", err)
	}
	if !changed {
		return nil
	}
	return s.emitChat(ctx, info.ID)
}

// RenameUntitled asks resolve for a name for every chat still without one (empty or only the number).
func (s *ChatService) RenameUntitled(ctx context.Context, resolve TitleResolver) error {
	untitled, err := s.store.ListUntitledChats(ctx)
	if err != nil {
		return serviceError("listar chats sem nome", err)
	}
	for _, info := range untitled {
		if err := s.RenameChat(ctx, resolve(ctx, info)); err != nil {
			return err
		}
	}
	return nil
}

// ChatAliasResolver gives the id a chat should be stored under; the same id when it is already right.
type ChatAliasResolver func(ctx context.Context, chatID string) string

// ChatDataMover moves what the provider keeps per chat outside the history (download data).
type ChatDataMover func(ctx context.Context, fromID, intoID string) error

// MergeAliases joins every chat stored under another id of the same person into the right one.
func (s *ChatService) MergeAliases(ctx context.Context, canonical ChatAliasResolver, move ChatDataMover) error {
	chats, err := s.store.ListChats(ctx)
	if err != nil {
		return serviceError("listar chats para juntar", err)
	}
	for _, c := range chats {
		into := canonical(ctx, c.ID)
		if into == c.ID {
			continue
		}
		if err := move(ctx, c.ID, into); err != nil {
			return serviceError("mover dados do chat "+c.ID, err)
		}
		if err := s.store.MergeChat(ctx, c.ID, into); err != nil {
			return serviceError("juntar chat "+c.ID, err)
		}
	}
	return nil
}

// NotifyChat emits the chat again, for changes outside the history such as a new photo.
func (s *ChatService) NotifyChat(ctx context.Context, chatID string) {
	err := s.emitChat(ctx, chatID)
	if err != nil && !errors.Is(err, history.ErrNotFound) {
		log.Printf("[SERVICE] erro ao avisar mudança do chat %s: %v", chatID, err)
	}
}

func (s *ChatService) SetMediaPath(ctx context.Context, chatID, messageID, path string) error {
	if err := s.store.SetMediaPath(ctx, chatID, messageID, path); err != nil {
		return serviceError("gravar caminho da mídia", err)
	}
	return nil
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

// FindChat reads one chat of the history with its last message.
func (s *ChatService) FindChat(ctx context.Context, chatID string) (domain.Chat, error) {
	found, err := s.store.FindChat(ctx, chatID)
	if errors.Is(err, history.ErrNotFound) {
		return found, fmt.Errorf("%w: %w", chatNotFound(), err)
	}
	if err != nil {
		return found, serviceError("ler chat", err)
	}
	return found, nil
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
		return chatNotFound()
	}
	if err != nil {
		return serviceError("marcar como lido", err)
	}
	return s.emitChat(ctx, chatID)
}

// Clear wipes the history and the photos and files downloaded for the account.
func (s *ChatService) Clear(ctx context.Context) error {
	if err := s.store.Clear(ctx); err != nil {
		return serviceError("limpar histórico", err)
	}
	if err := s.layout.Clear(); err != nil {
		return serviceError("apagar arquivos baixados", err)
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
	if errors.Is(err, history.ErrNotFound) {
		return err
	}
	if err != nil {
		return serviceError("ler chat atualizado", err)
	}
	updated.AvatarPath = s.avatars.Find(chatID)
	s.emitter.Emit(s.prefix+".chat", updated)
	return nil
}

// UpdateMessage applies change to a stored message and, when something changed, saves it and tells the
// UI with the same id. A message that is the last of its chat also refreshes the chat.
func (s *ChatService) UpdateMessage(ctx context.Context, chatID, id string, change MessageChange) (domain.Message, error) {
	s.changes.Lock()
	defer s.changes.Unlock()
	msg, err := s.FindMessage(ctx, chatID, id)
	if err != nil {
		return msg, err
	}
	if !change(&msg) {
		return msg, nil
	}
	if err := s.store.ReplaceMessage(ctx, msg); err != nil {
		return msg, serviceError("atualizar mensagem", err)
	}
	s.emitter.Emit(s.prefix+".message", msg)
	s.emitChatWhenLast(ctx, msg)
	return msg, nil
}

// ApplyRemoteChange is UpdateMessage for network events: a message this history never had (older
// than the first sync, or already deleted here) is not an error.
func (s *ChatService) ApplyRemoteChange(ctx context.Context, chatID, id string, change MessageChange) {
	_, err := s.UpdateMessage(ctx, chatID, id, change)
	if err == nil || errors.Is(err, history.ErrNotFound) {
		return
	}
	log.Printf("[SERVICE] erro ao atualizar mensagem %s de %s: %v", id, chatID, err)
}

func (s *ChatService) emitChatWhenLast(ctx context.Context, msg domain.Message) {
	current, err := s.store.FindChat(ctx, msg.ChatID)
	if err != nil || current.LastMessage == nil || current.LastMessage.ID != msg.ID {
		return
	}
	current.AvatarPath = s.avatars.Find(msg.ChatID)
	s.emitter.Emit(s.prefix+".chat", current)
}

// RemoveMessage deletes a message only from this history ("delete for me").
func (s *ChatService) RemoveMessage(ctx context.Context, chatID, id string) error {
	err := s.store.DeleteMessage(ctx, chatID, id)
	if errors.Is(err, history.ErrNotFound) {
		return messageNotFound(err)
	}
	if err != nil {
		return serviceError("apagar mensagem", err)
	}
	return s.emitChat(ctx, chatID)
}

// ownUnreadLimit bounds how far back a "read up to here" update looks for my messages.
const ownUnreadLimit = 500

func (s *ChatService) ListOwnUnread(ctx context.Context, chatID string) ([]domain.Message, error) {
	msgs, err := s.store.ListOwnUnread(ctx, chatID, ownUnreadLimit)
	if err != nil {
		return nil, serviceError("listar mensagens minhas não lidas", err)
	}
	return msgs, nil
}

func (s *ChatService) FindChatsOfMessage(ctx context.Context, id string) ([]string, error) {
	chats, err := s.store.FindChatsOfMessage(ctx, id)
	if err != nil {
		return nil, serviceError("procurar conversa da mensagem", err)
	}
	return chats, nil
}

// SetMute applies a mute that changed in the account (0 not muted, history.MutedForever).
func (s *ChatService) SetMute(ctx context.Context, chatID string, mutedUntil int64) {
	changed, err := s.store.SaveMute(ctx, chatID, mutedUntil)
	s.notifySetting(ctx, chatID, changed, err)
}

// SetArchived applies an archive or unarchive that happened in the account.
func (s *ChatService) SetArchived(ctx context.Context, chatID string, archived bool) {
	changed, err := s.store.SaveArchived(ctx, chatID, archived)
	s.notifySetting(ctx, chatID, changed, err)
}

func (s *ChatService) notifySetting(ctx context.Context, chatID string, changed bool, err error) {
	if err != nil {
		log.Printf("[SERVICE] erro ao salvar configuração do chat %s: %v", chatID, err)
		return
	}
	if changed {
		s.NotifyChat(ctx, chatID)
	}
}

// EmitStickers tells the UI the sticker list changed; it asks stickers.list again.
func (s *ChatService) EmitStickers() {
	s.emitter.Emit(s.prefix+".stickers", struct{}{})
}

// EmitTyping and EmitPresence pass along what is never stored.
func (s *ChatService) EmitTyping(typing domain.Typing) {
	s.emitter.Emit(s.prefix+".typing", typing)
}

func (s *ChatService) EmitPresence(presence domain.Presence) {
	s.emitter.Emit(s.prefix+".presence", presence)
}

func chatNotFound() *protocol.Error {
	return protocol.NewError(protocol.CodeNotFound, "Conversa não encontrada. Atualize a lista.")
}

func messageNotFound(err error) error {
	return fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeNotFound, "Mensagem não encontrada. Atualize a conversa."), err)
}

func serviceError(action string, err error) error {
	log.Printf("[SERVICE] erro ao %s: %v", action, err)
	return fmt.Errorf("erro ao %s: %w", action, err)
}
