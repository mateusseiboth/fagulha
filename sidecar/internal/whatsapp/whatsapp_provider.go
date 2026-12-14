package whatsapp

import (
	"context"
	"encoding/json"
	"fmt"
	"log"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

const providerName = "whatsapp"

type WhatsAppProvider struct {
	client   Client
	chats    *chat.ChatService
	status   *provider.StatusTracker
	emitter  domain.Emitter
	handlers provider.HandlerMap
	lifetime context.Context
	cancel   context.CancelFunc
}

func newWhatsAppProvider(client Client, chats *chat.ChatService, emitter domain.Emitter) *WhatsAppProvider {
	lifetime, cancel := context.WithCancel(context.Background())
	p := &WhatsAppProvider{
		client:   client,
		chats:    chats,
		status:   provider.NewStatusTracker(providerName, emitter),
		emitter:  emitter,
		lifetime: lifetime,
		cancel:   cancel,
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
		RequireListable:  func() error { return nil },
		AccountName:      p.accountName,
	})
	p.handlers = provider.HandlerMap{
		"status":  p.handleStatus,
		"connect": p.handleConnect,
		"logout":  p.handleLogout,
	}.Merge(chat.NewChatHandlers(chats)).Merge(messaging).Merge(interactions).Merge(stickers)
	client.SetListener(p)
	return p
}

func (p *WhatsAppProvider) Name() string { return providerName }

func (p *WhatsAppProvider) Handle(ctx context.Context, method string, params json.RawMessage) (any, error) {
	return p.handlers.Handle(ctx, method, params)
}

func (p *WhatsAppProvider) Close() error {
	p.cancel()
	p.client.Disconnect()
	if err := p.client.Close(); err != nil {
		return fmt.Errorf("erro ao fechar cliente do WhatsApp: %w", err)
	}
	return nil
}

func (p *WhatsAppProvider) handleStatus(context.Context, json.RawMessage) (any, error) {
	return p.status.Status(), nil
}

// handleConnect is idempotent: a second call while connecting or pairing only returns the status.
func (p *WhatsAppProvider) handleConnect(context.Context, json.RawMessage) (any, error) {
	if !p.status.Transition(domain.StateConnecting, domain.StateDisconnected) {
		return p.status.Status(), nil
	}
	if err := p.client.Connect(); err != nil {
		p.status.Set(domain.StateDisconnected, nil)
		return nil, provider.Fail("Não foi possível conectar ao WhatsApp. Verifique a internet e tente de novo.", err)
	}
	p.startPairingWhenNeeded()
	return p.status.Status(), nil
}

func (p *WhatsAppProvider) startPairingWhenNeeded() {
	if p.client.HasSession() {
		return
	}
	p.status.Transition(domain.StatePairing, domain.StateConnecting)
}

func (p *WhatsAppProvider) handleLogout(ctx context.Context, _ json.RawMessage) (any, error) {
	if err := p.client.Logout(ctx); err != nil {
		return nil, provider.Fail("Não foi possível sair do WhatsApp. Tente de novo.", err)
	}
	if err := p.chats.Clear(ctx); err != nil {
		return nil, err
	}
	p.status.Set(domain.StateDisconnected, nil)
	return p.status.Status(), nil
}

func (p *WhatsAppProvider) accountName() string {
	account := p.client.Account()
	if account == nil {
		return ""
	}
	return account.Name
}

func (p *WhatsAppProvider) accountID() string {
	account := p.client.Account()
	if account == nil {
		return ""
	}
	return account.ID
}

func (p *WhatsAppProvider) requireConnected() error {
	if p.status.IsIn(domain.StateConnected) {
		return nil
	}
	return protocol.NewError(protocol.CodeNotConnected, "WhatsApp desconectado. Conecte de novo pelo app.")
}

func (p *WhatsAppProvider) OnQR(code string) {
	p.status.Transition(domain.StatePairing, domain.StateConnecting, domain.StatePairing)
	p.emitter.Emit(providerName+".qr", QRCode{Code: code})
}

func (p *WhatsAppProvider) OnPairingFailed() {
	p.status.Set(domain.StateDisconnected, nil)
}

func (p *WhatsAppProvider) OnConnected() {
	p.status.Set(domain.StateConnected, p.client.Account())
}

// OnDisconnected only marks a reconnection: whatsmeow reconnects by itself.
func (p *WhatsAppProvider) OnDisconnected() {
	p.status.Transition(domain.StateConnecting, domain.StateConnected)
}

// OnLoggedOut runs when the phone unlinks this device; the local history belongs to that account.
func (p *WhatsAppProvider) OnLoggedOut() {
	if err := p.chats.Clear(p.lifetime); err != nil {
		log.Printf("[ERROR] erro ao limpar histórico após logout remoto: %v", err)
	}
	p.status.Set(domain.StateDisconnected, nil)
}

func (p *WhatsAppProvider) OnMessage(info history.ChatInfo, msg domain.Message) {
	if err := p.chats.ReceiveMessage(p.lifetime, info, msg); err != nil {
		log.Printf("[ERROR] erro ao registrar mensagem recebida %s: %v", msg.ID, err)
	}
}

func (p *WhatsAppProvider) OnChatRenamed(info history.ChatInfo) {
	if err := p.chats.RenameChat(p.lifetime, info); err != nil {
		log.Printf("[ERROR] erro ao renomear chat %s: %v", info.ID, err)
	}
}

func (p *WhatsAppProvider) OnNamesSynced() {
	p.RenameUntitled(p.lifetime)
}

// RenameUntitled names the chats saved without a name, also those from before names were resolved.
func (p *WhatsAppProvider) RenameUntitled(ctx context.Context) {
	if err := p.chats.RenameUntitled(ctx, p.client.ResolveChat); err != nil {
		log.Printf("[ERROR] erro ao nomear chats sem nome do WhatsApp: %v", err)
	}
}

// MergeAliasedChats joins the chats saved under a LID before its phone number was known. It runs
// when the sidecar opens, before the app lists the chats.
func (p *WhatsAppProvider) MergeAliasedChats(ctx context.Context) {
	if err := p.chats.MergeAliases(ctx, p.client.CanonicalChatID, p.client.MoveChatData); err != nil {
		log.Printf("[ERROR] erro ao juntar conversas repetidas do WhatsApp: %v", err)
	}
}

// OnPictureChanged drops the cached photo; the UI asks again when it sees the chat without one.
func (p *WhatsAppProvider) OnPictureChanged(chatID string) {
	if err := p.chats.Avatars().Forget(chatID); err != nil {
		log.Printf("[ERROR] erro ao esquecer foto de %s: %v", chatID, err)
	}
	p.chats.NotifyChat(p.lifetime, chatID)
}

func (p *WhatsAppProvider) OnHistoryChat(info history.ChatInfo, unread int, msgs []domain.Message) {
	if err := p.chats.ImportChat(p.lifetime, info, unread, msgs); err != nil {
		log.Printf("[ERROR] erro ao importar histórico do chat %s: %v", info.ID, err)
	}
}

func (p *WhatsAppProvider) OnMessageChanged(chatID, messageID string, change chat.MessageChange) {
	p.chats.ApplyRemoteChange(p.lifetime, chatID, messageID, change)
}

func (p *WhatsAppProvider) OnTyping(typing domain.Typing) {
	p.chats.EmitTyping(typing)
}

func (p *WhatsAppProvider) OnPresence(presence domain.Presence) {
	p.chats.EmitPresence(presence)
}

func (p *WhatsAppProvider) OnChatMuted(chatID string, mutedUntil int64) {
	p.chats.SetMute(p.lifetime, chatID, mutedUntil)
}

func (p *WhatsAppProvider) OnChatArchived(chatID string, archived bool) {
	p.chats.SetArchived(p.lifetime, chatID, archived)
}

func (p *WhatsAppProvider) OnChatRead(chatID string) {
	if err := p.chats.MarkRead(p.lifetime, chatID); err != nil {
		log.Printf("[SERVICE] conversa %s lida em outro aparelho não zerou: %v", chatID, err)
	}
}

func (p *WhatsAppProvider) OnStickersChanged() {
	p.chats.EmitStickers()
}
