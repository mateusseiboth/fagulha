package telegram

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"sync"

	"github.com/gotd/td/tg"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

const (
	providerName   = "telegram"
	connectFailure = "Não foi possível conectar ao Telegram. Verifique a internet e tente de novo."
	loginFailure   = "Não foi possível entrar no Telegram. Tente de novo."
)

var loginErrors = map[error]*protocol.Error{
	ErrInvalidPhone:    protocol.NewError(protocol.CodeInvalidRequest, "Número de telefone inválido. Use o formato +5511999999999."),
	ErrInvalidCode:     protocol.NewError(protocol.CodeInvalidRequest, "Código inválido ou expirado. Confira e tente de novo."),
	ErrInvalidPassword: protocol.NewError(protocol.CodeInvalidRequest, "Senha incorreta. Tente de novo."),
	ErrSignUpRequired:  protocol.NewError(protocol.CodeInvalidRequest, "Este número não tem conta no Telegram. Crie a conta pelo app oficial."),
}

type phoneParams struct {
	Phone string `json:"phone"`
}

type codeParams struct {
	Code string `json:"code"`
}

type passwordParams struct {
	Password string `json:"password"`
}

// pendingLogin is the phone and hash between login.phone and login.code.
type pendingLogin struct {
	phone    string
	codeHash string
}

type TelegramProvider struct {
	client     Client
	chats      *chat.ChatService
	status     *provider.StatusTracker
	handlers   provider.HandlerMap
	lifetime   context.Context
	cancel     context.CancelFunc
	background sync.WaitGroup

	mu      sync.Mutex
	pending pendingLogin
	// outboxRead is the last of my messages read by the other side, per chat, to mark older pages
	// fetched later.
	outboxRead map[string]int
}

func newTelegramProvider(client Client, chats *chat.ChatService, emitter domain.Emitter) *TelegramProvider {
	lifetime, cancel := context.WithCancel(context.Background())
	p := &TelegramProvider{
		client:     client,
		chats:      chats,
		status:     provider.NewStatusTracker(providerName, emitter),
		lifetime:   lifetime,
		cancel:     cancel,
		outboxRead: map[string]int{},
	}
	messaging := chat.NewMessagingHandlers(chat.MessagingConfig{
		Service:          chats,
		Messenger:        client,
		RequireConnected: p.requireConnected,
		AccountName:      p.accountName,
	})
	interactions := chat.NewInteractionHandlers(chat.InteractionConfig{
		Service:          chats,
		Interactor:       client,
		RequireConnected: p.requireConnected,
		AccountName:      p.accountName,
		AccountID:        p.accountID,
	})
	stickers := chat.NewStickerHandlers(chat.StickerConfig{
		Service:          chats,
		Source:           client,
		RequireConnected: p.requireConnected,
		RequireListable:  p.requireConnected,
		AccountName:      p.accountName,
	})
	p.handlers = chat.NewChatHandlers(chats).Merge(messaging).Merge(interactions).Merge(stickers).Merge(provider.HandlerMap{
		"status":         p.handleStatus,
		"connect":        p.handleConnect,
		"logout":         p.handleLogout,
		"messages.list":  p.handleListMessages,
		"login.phone":    p.handleLoginPhone,
		"login.code":     p.handleLoginCode,
		"login.password": p.handleLoginPassword,
	})
	client.SetListener(p)
	return p
}

func (p *TelegramProvider) Name() string { return providerName }

func (p *TelegramProvider) Handle(ctx context.Context, method string, params json.RawMessage) (any, error) {
	return p.handlers.Handle(ctx, method, params)
}

func (p *TelegramProvider) Close() error {
	p.cancel()
	p.waitBackground()
	if err := p.client.Close(); err != nil {
		return fmt.Errorf("erro ao fechar cliente do Telegram: %w", err)
	}
	return nil
}

func (p *TelegramProvider) waitBackground() {
	p.background.Wait()
}

func (p *TelegramProvider) handleStatus(context.Context, json.RawMessage) (any, error) {
	return p.status.Status(), nil
}

// handleConnect resumes a stored session. Without one the UI must go through login.phone.
func (p *TelegramProvider) handleConnect(ctx context.Context, _ json.RawMessage) (any, error) {
	if !p.status.IsIn(domain.StateDisconnected) {
		return p.status.Status(), nil
	}
	hasSession, err := p.client.HasSession(ctx)
	if err != nil {
		return nil, provider.Fail(connectFailure, err)
	}
	if !hasSession {
		return nil, authRequired("Entre com seu número de telefone para conectar o Telegram.")
	}
	if !p.status.Transition(domain.StateConnecting, domain.StateDisconnected) {
		return p.status.Status(), nil
	}
	account, err := p.startAuthorized(ctx)
	if err != nil {
		p.status.Set(domain.StateDisconnected, nil)
		return nil, err
	}
	if account == nil {
		p.status.Set(domain.StateDisconnected, nil)
		return nil, authRequired("Sua sessão do Telegram expirou. Entre com seu telefone de novo.")
	}
	p.becomeConnected(account)
	return p.status.Status(), nil
}

func (p *TelegramProvider) startAuthorized(ctx context.Context) (*domain.Account, error) {
	if err := p.client.Start(ctx); err != nil {
		return nil, provider.Fail(connectFailure, err)
	}
	account, err := p.client.AuthStatus(ctx)
	if err != nil {
		return nil, provider.Fail(connectFailure, err)
	}
	return account, nil
}

func (p *TelegramProvider) handleLoginPhone(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[phoneParams](raw)
	if err != nil {
		return nil, err
	}
	phone := strings.TrimSpace(params.Phone)
	if phone == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Informe o número de telefone.")
	}
	if p.status.IsIn(domain.StateConnected) {
		return p.status.Status(), nil
	}
	p.status.Transition(domain.StateConnecting, domain.StateDisconnected)
	if err := p.client.Start(ctx); err != nil {
		p.status.Set(domain.StateDisconnected, nil)
		return nil, provider.Fail(connectFailure, err)
	}
	codeHash, err := p.client.SendCode(ctx, phone)
	if err != nil {
		p.status.Set(domain.StateDisconnected, nil)
		return nil, translateLoginError(err, "Não foi possível enviar o código. Tente de novo.")
	}
	p.setPending(pendingLogin{phone: phone, codeHash: codeHash})
	p.status.Set(domain.StateCodeRequired, nil)
	return p.status.Status(), nil
}

func (p *TelegramProvider) handleLoginCode(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[codeParams](raw)
	if err != nil {
		return nil, err
	}
	if !p.status.IsIn(domain.StateCodeRequired) {
		return nil, authRequired("Informe o telefone antes do código.")
	}
	code := strings.TrimSpace(params.Code)
	if code == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Informe o código recebido.")
	}
	pending := p.currentPending()
	account, err := p.client.SignIn(ctx, pending.phone, code, pending.codeHash)
	if errors.Is(err, ErrPasswordNeeded) {
		p.status.Set(domain.StatePasswordRequired, nil)
		return p.status.Status(), nil
	}
	if err != nil {
		return nil, translateLoginError(err, loginFailure)
	}
	p.becomeConnected(account)
	return p.status.Status(), nil
}

func (p *TelegramProvider) handleLoginPassword(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[passwordParams](raw)
	if err != nil {
		return nil, err
	}
	if !p.status.IsIn(domain.StatePasswordRequired) {
		return nil, authRequired("Informe o código antes da senha.")
	}
	if params.Password == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Informe a senha da verificação em duas etapas.")
	}
	account, err := p.client.CheckPassword(ctx, params.Password)
	if err != nil {
		return nil, translateLoginError(err, loginFailure)
	}
	p.becomeConnected(account)
	return p.status.Status(), nil
}

func translateLoginError(err error, fallback string) error {
	for target, screenErr := range loginErrors {
		if errors.Is(err, target) {
			return fmt.Errorf("%w: %w", screenErr, err)
		}
	}
	return provider.Fail(fallback, err)
}

func (p *TelegramProvider) becomeConnected(account *domain.Account) {
	p.setPending(pendingLogin{})
	p.status.Set(domain.StateConnected, account)
	p.background.Go(p.syncDialogs)
}

// syncDialogs fills the chat list with what the server has, so the list is not empty after login.
func (p *TelegramProvider) syncDialogs() {
	dialogs, err := p.client.FetchDialogs(p.lifetime)
	if err != nil {
		log.Printf("[SERVICE] erro ao sincronizar conversas do Telegram: %v", err)
		return
	}
	for _, dialog := range dialogs {
		if err := p.chats.ImportChat(p.lifetime, dialog.Chat, dialog.Unread, buildDialogMessages(dialog)); err != nil {
			log.Printf("[SERVICE] erro ao importar conversa %s do Telegram: %v", dialog.Chat.ID, err)
		}
		p.chats.SetMute(p.lifetime, dialog.Chat.ID, dialog.MutedUntil)
		p.chats.SetArchived(p.lifetime, dialog.Chat.ID, dialog.Archived)
		p.OnOutboxRead(dialog.Chat.ID, dialog.ReadOutboxMaxID)
	}
}

func buildDialogMessages(dialog Dialog) []domain.Message {
	if dialog.LastMessage == nil {
		return nil
	}
	return []domain.Message{*dialog.LastMessage}
}

// handleListMessages serves the local history and, when online and the page is short, fetches the
// older part from the server first.
func (p *TelegramProvider) handleListMessages(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[chat.ListMessagesParams](raw)
	if err != nil {
		return nil, err
	}
	page, err := p.chats.ListMessages(ctx, params)
	if err != nil {
		return nil, err
	}
	missing := chat.ResolvePageSize(params.Limit) - len(page)
	if missing <= 0 || !p.status.IsIn(domain.StateConnected) {
		return page, nil
	}
	if !p.backfill(ctx, params.ChatID, buildOldestID(page, params.Before), missing) {
		return page, nil
	}
	return p.chats.ListMessages(ctx, params)
}

func buildOldestID(page []domain.Message, before string) string {
	if len(page) == 0 {
		return before
	}
	return page[0].ID
}

// backfill reports whether something new was stored. A server failure is not fatal: the local page
// is still a valid answer.
func (p *TelegramProvider) backfill(ctx context.Context, chatID, beforeID string, limit int) bool {
	older, err := p.client.FetchHistory(ctx, chatID, beforeID, limit)
	if err != nil {
		log.Printf("[SERVICE] erro ao buscar histórico antigo de %s: %v", chatID, err)
		return false
	}
	if len(older) == 0 {
		return false
	}
	if err := p.chats.SaveHistory(ctx, older); err != nil {
		log.Printf("[SERVICE] erro ao salvar histórico antigo de %s: %v", chatID, err)
		return false
	}
	p.markOutboxRead(ctx, chatID, p.knownOutboxRead(chatID))
	return true
}

func (p *TelegramProvider) handleLogout(ctx context.Context, _ json.RawMessage) (any, error) {
	if err := p.client.Logout(ctx); err != nil {
		return nil, provider.Fail("Não foi possível sair do Telegram. Tente de novo.", err)
	}
	if err := p.chats.Clear(ctx); err != nil {
		return nil, err
	}
	p.setPending(pendingLogin{})
	p.status.Set(domain.StateDisconnected, nil)
	return p.status.Status(), nil
}

// RenameUntitled gives the chats saved without a name (before names were never empty) at least their
// fallback title; the real name comes with the next dialog sync or message.
func (p *TelegramProvider) RenameUntitled(ctx context.Context) {
	err := p.chats.RenameUntitled(ctx, func(_ context.Context, info history.ChatInfo) history.ChatInfo {
		return chatInfoOf(info.ID, tg.Entities{})
	})
	if err != nil {
		log.Printf("[ERROR] erro ao nomear chats sem nome do Telegram: %v", err)
	}
}

func (p *TelegramProvider) requireConnected() error {
	if p.status.IsIn(domain.StateConnected) {
		return nil
	}
	return protocol.NewError(protocol.CodeNotConnected, "Telegram desconectado. Conecte de novo pelo app.")
}

func (p *TelegramProvider) accountID() string {
	account := p.status.Status().Account
	if account == nil {
		return ""
	}
	return account.ID
}

func (p *TelegramProvider) accountName() string {
	account := p.status.Status().Account
	if account == nil {
		return ""
	}
	return account.Name
}

func (p *TelegramProvider) setPending(pending pendingLogin) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.pending = pending
}

func (p *TelegramProvider) currentPending() pendingLogin {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.pending
}

func (p *TelegramProvider) OnMessage(info history.ChatInfo, msg domain.Message) {
	if err := p.chats.ReceiveMessage(p.lifetime, info, msg); err != nil {
		log.Printf("[ERROR] erro ao registrar mensagem recebida %s: %v", msg.ID, err)
	}
}

// OnStopped runs when the gotd loop ends: network loss without recovery, revoked session or shutdown.
func (p *TelegramProvider) OnStopped(err error) {
	log.Printf("[SERVICE] conexão com o Telegram encerrada: %v", err)
	p.setPending(pendingLogin{})
	p.status.Set(domain.StateDisconnected, nil)
}

// OnMessageChanged resolves the chat of a private or basic group message by its id, which Telegram
// keeps unique per account; channel ids repeat between channels and always come with the chat.
func (p *TelegramProvider) OnMessageChanged(chatID, messageID string, change chat.MessageChange) {
	for _, target := range p.findChangedChats(chatID, messageID) {
		p.chats.ApplyRemoteChange(p.lifetime, target, messageID, change)
	}
}

func (p *TelegramProvider) findChangedChats(chatID, messageID string) []string {
	if chatID != "" {
		return []string{chatID}
	}
	chats, err := p.chats.FindChatsOfMessage(p.lifetime, messageID)
	if err != nil {
		return nil
	}
	return slices.DeleteFunc(chats, func(id string) bool { return strings.HasPrefix(id, peerTypeChannel+":") })
}

// OnOutboxRead marks as read my messages up to maxID; Telegram ids grow within a chat.
func (p *TelegramProvider) OnOutboxRead(chatID string, maxID int) {
	if chatID == "" || maxID <= 0 {
		return
	}
	p.rememberOutboxRead(chatID, maxID)
	p.markOutboxRead(p.lifetime, chatID, maxID)
}

func (p *TelegramProvider) rememberOutboxRead(chatID string, maxID int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.outboxRead[chatID] = max(p.outboxRead[chatID], maxID)
}

func (p *TelegramProvider) knownOutboxRead(chatID string) int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.outboxRead[chatID]
}

func (p *TelegramProvider) markOutboxRead(ctx context.Context, chatID string, maxID int) {
	if maxID <= 0 {
		return
	}
	pending, err := p.chats.ListOwnUnread(ctx, chatID)
	if err != nil {
		return
	}
	for _, msg := range pending {
		if parseMessageID(msg.ID) <= maxID {
			p.chats.ApplyRemoteChange(ctx, chatID, msg.ID, chat.ChangeStatus(domain.StatusRead))
		}
	}
}

func (p *TelegramProvider) OnTyping(typing domain.Typing) {
	p.chats.EmitTyping(typing)
}

func (p *TelegramProvider) OnPresence(presence domain.Presence) {
	p.chats.EmitPresence(presence)
}

func (p *TelegramProvider) OnChatMuted(chatID string, mutedUntil int64) {
	p.chats.SetMute(p.lifetime, chatID, mutedUntil)
}

func (p *TelegramProvider) OnChatArchived(chatID string, archived bool) {
	p.chats.SetArchived(p.lifetime, chatID, archived)
}

func (p *TelegramProvider) OnStickersChanged() {
	p.chats.EmitStickers()
}

func authRequired(message string) *protocol.Error {
	return protocol.NewError(protocol.CodeAuthRequired, message)
}
