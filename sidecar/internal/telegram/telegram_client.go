// Package telegram implements the Telegram provider on top of gotd/td (phone, code and 2FA login).
package telegram

import (
	"context"
	"errors"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

// Login outcomes the provider turns into screen messages.
var (
	ErrPasswordNeeded   = errors.New("conta com verificação em duas etapas")
	ErrInvalidPhone     = errors.New("telefone inválido")
	ErrInvalidCode      = errors.New("código inválido ou expirado")
	ErrInvalidPassword  = errors.New("senha inválida")
	ErrSignUpRequired   = errors.New("telefone sem conta no Telegram")
	ErrNotRunning       = errors.New("cliente do Telegram parado")
	ErrStartTimeout     = errors.New("sem resposta do Telegram a tempo")
	ErrUnknownChat      = errors.New("conversa sem dados de acesso")
	ErrMissingAPIConfig = errors.New("TELEGRAM_API_ID ou TELEGRAM_API_HASH ausente")
)

// Client is everything the provider needs from Telegram. The real one wraps gotd; tests use a fake so
// no account is ever touched.
type Client interface {
	chat.Messenger
	chat.Interactor
	chat.StickerSource
	HasSession(ctx context.Context) (bool, error)
	// Start opens the connection and returns once the API is usable. Calling it again is a no-op.
	Start(ctx context.Context) error
	// AuthStatus returns the account when the stored session is still authorized, nil otherwise.
	AuthStatus(ctx context.Context) (*domain.Account, error)
	SendCode(ctx context.Context, phone string) (codeHash string, err error)
	SignIn(ctx context.Context, phone, code, codeHash string) (*domain.Account, error)
	CheckPassword(ctx context.Context, password string) (*domain.Account, error)
	// Logout ends the session on the server when possible and always forgets it locally.
	Logout(ctx context.Context) error
	FetchDialogs(ctx context.Context) ([]Dialog, error)
	FetchHistory(ctx context.Context, chatID, beforeID string, limit int) ([]domain.Message, error)
	SetListener(listener Listener)
	Close() error
}

// Listener receives what arrives from Telegram, already translated to domain types.
type Listener interface {
	OnMessage(chat history.ChatInfo, msg domain.Message)
	OnStopped(err error)
	// OnMessageChanged: an edit, reaction or deletion. An empty chatID means a private chat or basic
	// group: their message ids are unique per account and Telegram does not say which chat it was.
	OnMessageChanged(chatID, messageID string, change chat.MessageChange)
	// OnOutboxRead: the other side read my messages up to maxID.
	OnOutboxRead(chatID string, maxID int)
	OnTyping(typing domain.Typing)
	OnPresence(presence domain.Presence)
	// OnChatMuted: mutedUntil is 0 when unmuted and history.MutedForever without end.
	OnChatMuted(chatID string, mutedUntil int64)
	OnChatArchived(chatID string, archived bool)
	OnStickersChanged()
}

// Dialog is one entry of the server chat list. ReadOutboxMaxID is the last of my messages the other
// side read; MutedUntil follows OnChatMuted.
type Dialog struct {
	Chat            history.ChatInfo
	Unread          int
	LastMessage     *domain.Message
	ReadOutboxMaxID int
	MutedUntil      int64
	Archived        bool
}

// Credentials are the app id and hash each user creates at my.telegram.org.
type Credentials struct {
	APIID   int
	APIHash string
}

func (c Credentials) IsComplete() bool {
	return c.APIID > 0 && c.APIHash != ""
}
