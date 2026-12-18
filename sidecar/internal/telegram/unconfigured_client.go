package telegram

import (
	"context"
	"database/sql"
	"fmt"
	"io"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

// unconfiguredClient stands in when TELEGRAM_API_ID/TELEGRAM_API_HASH are missing: the local history
// still opens, and every network call tells the user what to configure.
type unconfiguredClient struct {
	db *sql.DB
}

func newUnconfiguredClient(db *sql.DB) *unconfiguredClient {
	return &unconfiguredClient{db: db}
}

func missingConfiguration() error {
	return fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeAuthRequired,
		"Configure o ID e o hash da API do Telegram, criados em my.telegram.org, e abra o app de novo."), ErrMissingAPIConfig)
}

func (u *unconfiguredClient) HasSession(context.Context) (bool, error) {
	return false, missingConfiguration()
}

func (u *unconfiguredClient) Start(context.Context) error { return missingConfiguration() }

func (u *unconfiguredClient) AuthStatus(context.Context) (*domain.Account, error) {
	return nil, missingConfiguration()
}

func (u *unconfiguredClient) SendCode(context.Context, string) (string, error) {
	return "", missingConfiguration()
}

func (u *unconfiguredClient) SignIn(context.Context, string, string, string) (*domain.Account, error) {
	return nil, missingConfiguration()
}

func (u *unconfiguredClient) CheckPassword(context.Context, string) (*domain.Account, error) {
	return nil, missingConfiguration()
}

func (u *unconfiguredClient) Logout(context.Context) error { return nil }

func (u *unconfiguredClient) FetchDialogs(context.Context) ([]Dialog, error) {
	return nil, missingConfiguration()
}

func (u *unconfiguredClient) FetchHistory(context.Context, string, string, int) ([]domain.Message, error) {
	return nil, missingConfiguration()
}

func (u *unconfiguredClient) SendText(context.Context, chat.OutgoingText) (chat.SentMessage, error) {
	return chat.SentMessage{}, missingConfiguration()
}

func (u *unconfiguredClient) MarkRead(context.Context, domain.Message) error {
	return missingConfiguration()
}

func (u *unconfiguredClient) SendMedia(context.Context, chat.OutgoingMedia) (chat.SentMessage, error) {
	return chat.SentMessage{}, missingConfiguration()
}

func (u *unconfiguredClient) DownloadMedia(context.Context, domain.Message, io.Writer) error {
	return missingConfiguration()
}

func (u *unconfiguredClient) FetchAvatar(context.Context, string) ([]byte, error) {
	return nil, missingConfiguration()
}

func (u *unconfiguredClient) SetListener(Listener) {}

func (u *unconfiguredClient) Close() error {
	if err := u.db.Close(); err != nil {
		return fmt.Errorf("erro ao fechar banco do Telegram: %w", err)
	}
	return nil
}

// SetAvailable has nothing to announce: without configuration there is no connection.
func (u *unconfiguredClient) SetAvailable(context.Context, bool) error { return nil }

func (u *unconfiguredClient) SubscribePresence(context.Context, string) error {
	return missingConfiguration()
}

func (u *unconfiguredClient) SendTyping(context.Context, string, domain.TypingState) error {
	return missingConfiguration()
}

func (u *unconfiguredClient) React(context.Context, domain.Message, string) error {
	return missingConfiguration()
}

func (u *unconfiguredClient) Revoke(context.Context, domain.Message) error {
	return missingConfiguration()
}

func (u *unconfiguredClient) Edit(context.Context, domain.Message, string) error {
	return missingConfiguration()
}

func (u *unconfiguredClient) Forward(context.Context, domain.Message, string) (chat.SentMessage, error) {
	return chat.SentMessage{}, missingConfiguration()
}

func (u *unconfiguredClient) ListMembers(context.Context, string) ([]domain.Member, error) {
	return nil, missingConfiguration()
}

func (u *unconfiguredClient) Archive(context.Context, domain.Chat, bool) error {
	return missingConfiguration()
}

func (u *unconfiguredClient) ListStickers(context.Context) ([]domain.StickerItem, error) {
	return nil, missingConfiguration()
}

func (u *unconfiguredClient) DownloadSticker(context.Context, string, io.Writer) (domain.StickerItem, error) {
	return domain.StickerItem{}, missingConfiguration()
}

func (u *unconfiguredClient) SendSticker(context.Context, chat.OutgoingSticker) (chat.SentMessage, domain.Media, error) {
	return chat.SentMessage{}, domain.Media{}, missingConfiguration()
}
