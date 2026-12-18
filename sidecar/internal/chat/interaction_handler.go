package chat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

// Interactor is the network side of presence, typing, reactions, deletion, edition, forwarding and
// group members; each provider client implements it.
type Interactor interface {
	// SubscribePresence asks for online/last seen updates of a person; a no-op for groups.
	SubscribePresence(ctx context.Context, chatID string) error
	// SetAvailable says whether I am at the computer: only then contacts see me online. It is
	// remembered while disconnected and announced on every connection.
	SetAvailable(ctx context.Context, available bool) error
	SendTyping(ctx context.Context, chatID string, state domain.TypingState) error
	// React puts my reaction on msg; an empty emoji removes it.
	React(ctx context.Context, msg domain.Message, emoji string) error
	// Revoke deletes one of my messages for everyone.
	Revoke(ctx context.Context, msg domain.Message) error
	Edit(ctx context.Context, msg domain.Message, text string) error
	Forward(ctx context.Context, msg domain.Message, toChatID string) (SentMessage, error)
	ListMembers(ctx context.Context, chatID string) ([]domain.Member, error)
	// Archive moves a chat of the history to the archive of the account, or back; target carries the
	// last message, which WhatsApp asks for.
	Archive(ctx context.Context, target domain.Chat, archived bool) error
}

// InteractionConfig binds the shared handlers to one provider. AccountID names my reactions.
type InteractionConfig struct {
	Service          *ChatService
	Interactor       Interactor
	RequireConnected func() error
	AccountName      func() string
	AccountID        func() string
}

type chatRefParams struct {
	ChatID string `json:"chatId"`
}

type availabilityParams struct {
	Available bool `json:"available"`
}

type typingParams struct {
	ChatID string             `json:"chatId"`
	State  domain.TypingState `json:"state"`
}

type reactParams struct {
	ChatID    string `json:"chatId"`
	MessageID string `json:"messageId"`
	Emoji     string `json:"emoji"`
}

type deleteParams struct {
	ChatID      string `json:"chatId"`
	MessageID   string `json:"messageId"`
	ForEveryone bool   `json:"forEveryone"`
}

type editParams struct {
	ChatID    string `json:"chatId"`
	MessageID string `json:"messageId"`
	Text      string `json:"text"`
}

type archiveParams struct {
	ChatID   string `json:"chatId"`
	Archived bool   `json:"archived"`
}

// archiveFailures is the screen message when the account refuses to archive or unarchive.
var archiveFailures = map[bool]string{
	true:  "Conversa não arquivada. Tente de novo.",
	false: "Conversa não desarquivada. Tente de novo.",
}

type forwardParams struct {
	FromChatID string `json:"fromChatId"`
	MessageID  string `json:"messageId"`
	ToChatID   string `json:"toChatId"`
}

var typingStates = map[domain.TypingState]bool{
	domain.TypingComposing: true, domain.TypingRecording: true, domain.TypingPaused: true,
}

type interactionHandler struct {
	InteractionConfig
	deleters map[bool]func(ctx context.Context, msg domain.Message) error
}

func NewInteractionHandlers(cfg InteractionConfig) provider.HandlerMap {
	h := &interactionHandler{InteractionConfig: cfg}
	h.deleters = map[bool]func(context.Context, domain.Message) error{
		false: h.deleteForMe,
		true:  h.deleteForEveryone,
	}
	return provider.HandlerMap{
		"presence.subscribe": h.handleSubscribePresence,
		"presence.set":       h.handleSetAvailable,
		"typing.send":        h.handleTyping,
		"messages.react":     h.handleReact,
		"messages.delete":    h.handleDelete,
		"messages.edit":      h.handleEdit,
		"messages.forward":   h.handleForward,
		"chat.members":       h.handleMembers,
		"chats.archive":      h.handleArchive,
	}
}

func (h *interactionHandler) handleSubscribePresence(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := h.decodeChat(raw)
	if err != nil {
		return nil, err
	}
	if err := h.Interactor.SubscribePresence(ctx, params.ChatID); err != nil {
		return nil, provider.Fail("Não foi possível acompanhar o status do contato.", err)
	}
	return struct{}{}, nil
}

// handleSetAvailable does not require a connection: the choice is announced when one opens.
func (h *interactionHandler) handleSetAvailable(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[availabilityParams](raw)
	if err != nil {
		return nil, err
	}
	if err := h.Interactor.SetAvailable(ctx, params.Available); err != nil {
		return nil, provider.Fail("Não foi possível atualizar o seu status.", err)
	}
	return struct{}{}, nil
}

func (h *interactionHandler) decodeChat(raw json.RawMessage) (chatRefParams, error) {
	params, err := protocol.DecodeParams[chatRefParams](raw)
	if err != nil {
		return params, err
	}
	if err := h.RequireConnected(); err != nil {
		return params, err
	}
	if params.ChatID == "" {
		return params, protocol.NewError(protocol.CodeInvalidRequest, "Escolha a conversa.")
	}
	return params, nil
}

func (h *interactionHandler) handleTyping(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[typingParams](raw)
	if err != nil {
		return nil, err
	}
	if err := h.RequireConnected(); err != nil {
		return nil, err
	}
	if params.ChatID == "" || !typingStates[params.State] {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Conversa ou estado inválido.")
	}
	if err := h.Interactor.SendTyping(ctx, params.ChatID, params.State); err != nil {
		return nil, provider.Fail("Não foi possível avisar que você está digitando.", err)
	}
	return struct{}{}, nil
}

func (h *interactionHandler) handleReact(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[reactParams](raw)
	if err != nil {
		return nil, err
	}
	msg, err := h.findLive(ctx, params.ChatID, params.MessageID)
	if err != nil {
		return nil, err
	}
	emoji := strings.TrimSpace(params.Emoji)
	if err := h.Interactor.React(ctx, msg, emoji); err != nil {
		return nil, provider.Fail("Reação não enviada. Tente de novo.", err)
	}
	mine := domain.Reaction{Emoji: emoji, SenderID: h.AccountID(), SenderName: h.AccountName(), FromMe: true}
	if _, err := h.Service.UpdateMessage(ctx, msg.ChatID, msg.ID, ChangeReaction(mine)); err != nil {
		return nil, err
	}
	return struct{}{}, nil
}

// findLive reads a message the network can still act on: connected, and not deleted for everyone.
func (h *interactionHandler) findLive(ctx context.Context, chatID, messageID string) (domain.Message, error) {
	if err := h.RequireConnected(); err != nil {
		return domain.Message{}, err
	}
	msg, err := h.Service.FindMessage(ctx, chatID, messageID)
	if err != nil {
		return msg, err
	}
	if msg.Deleted {
		return msg, protocol.NewError(protocol.CodeInvalidRequest, "Esta mensagem foi apagada.")
	}
	return msg, nil
}

func (h *interactionHandler) handleDelete(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[deleteParams](raw)
	if err != nil {
		return nil, err
	}
	msg, err := h.Service.FindMessage(ctx, params.ChatID, params.MessageID)
	if err != nil {
		return nil, err
	}
	if err := h.deleters[params.ForEveryone](ctx, msg); err != nil {
		return nil, err
	}
	return struct{}{}, nil
}

// deleteForMe only touches the local history, so it also works offline.
func (h *interactionHandler) deleteForMe(ctx context.Context, msg domain.Message) error {
	return h.Service.RemoveMessage(ctx, msg.ChatID, msg.ID)
}

func (h *interactionHandler) deleteForEveryone(ctx context.Context, msg domain.Message) error {
	live, err := h.findLive(ctx, msg.ChatID, msg.ID)
	if err != nil {
		return err
	}
	if !live.FromMe {
		return protocol.NewError(protocol.CodeInvalidRequest, "Só dá para apagar para todos as suas mensagens.")
	}
	if err := h.Interactor.Revoke(ctx, live); err != nil {
		return provider.Fail("Mensagem não apagada. Tente de novo.", err)
	}
	_, err = h.Service.UpdateMessage(ctx, live.ChatID, live.ID, ChangeDeleted())
	return err
}

func (h *interactionHandler) handleEdit(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[editParams](raw)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(params.Text) == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Escreva o novo texto.")
	}
	msg, err := h.findLive(ctx, params.ChatID, params.MessageID)
	if err != nil {
		return nil, err
	}
	if !msg.FromMe || msg.Media != nil {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Só dá para editar as suas mensagens de texto.")
	}
	if err := h.Interactor.Edit(ctx, msg, params.Text); err != nil {
		return nil, provider.Fail("Mensagem não editada. Tente de novo.", err)
	}
	return h.Service.UpdateMessage(ctx, msg.ChatID, msg.ID, ChangeText(params.Text))
}

func (h *interactionHandler) handleForward(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[forwardParams](raw)
	if err != nil {
		return nil, err
	}
	if params.ToChatID == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Escolha para qual conversa encaminhar.")
	}
	original, err := h.findLive(ctx, params.FromChatID, params.MessageID)
	if err != nil {
		return nil, err
	}
	sent, err := h.Interactor.Forward(ctx, original, params.ToChatID)
	if errors.Is(err, ErrMediaUnavailable) {
		return nil, fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeNotFound, "Arquivo indisponível. Baixe o arquivo e tente de novo."), err)
	}
	if err != nil {
		return nil, provider.Fail("Mensagem não encaminhada. Tente de novo.", err)
	}
	msg := h.buildForwarded(original, params.ToChatID, sent)
	if err := h.Service.RecordSent(ctx, history.ChatInfo{ID: params.ToChatID, Kind: sent.ChatKind}, msg); err != nil {
		return nil, err
	}
	return msg, nil
}

// buildForwarded is the copy of the original that now lives in the other chat, as mine.
func (h *interactionHandler) buildForwarded(original domain.Message, toChatID string, sent SentMessage) domain.Message {
	return domain.Message{
		ID:         sent.ID,
		ChatID:     toChatID,
		SenderID:   sent.SenderID,
		SenderName: h.AccountName(),
		FromMe:     true,
		Timestamp:  sent.Timestamp,
		Text:       original.Text,
		Media:      copyMedia(original.Media),
		Status:     domain.StatusSent,
		Forwarded:  true,
	}
}

func copyMedia(media *domain.Media) *domain.Media {
	if media == nil {
		return nil
	}
	copied := *media
	return &copied
}

func (h *interactionHandler) handleMembers(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := h.decodeChat(raw)
	if err != nil {
		return nil, err
	}
	members, err := h.Interactor.ListMembers(ctx, params.ChatID)
	if err != nil {
		return nil, provider.Fail("Não foi possível ler os participantes. Tente de novo.", err)
	}
	return members, nil
}

// handleArchive changes the account first and only then the local history, which tells the UI.
func (h *interactionHandler) handleArchive(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[archiveParams](raw)
	if err != nil {
		return nil, err
	}
	if err := h.RequireConnected(); err != nil {
		return nil, err
	}
	if params.ChatID == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Escolha a conversa.")
	}
	target, err := h.Service.FindChat(ctx, params.ChatID)
	if err != nil {
		return nil, err
	}
	if err := h.Interactor.Archive(ctx, target, params.Archived); err != nil {
		return nil, provider.Fail(archiveFailures[params.Archived], err)
	}
	h.Service.SetArchived(ctx, target.ID, params.Archived)
	return struct{}{}, nil
}

// NotGroup answers chat.members for a chat that has no members list.
func NotGroup() *protocol.Error {
	return protocol.NewError(protocol.CodeInvalidRequest, "Esta conversa não é um grupo.")
}
