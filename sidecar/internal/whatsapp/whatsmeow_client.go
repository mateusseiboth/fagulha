package whatsapp

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"reflect"
	"sync"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waHistorySync"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/database"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

var osInfoOnce sync.Once

// validChatServers are the JID servers a text can be sent to.
var validChatServers = map[string]bool{
	types.DefaultUserServer: true,
	types.HiddenUserServer:  true,
	types.GroupServer:       true,
	types.NewsletterServer:  true,
}

// whatsmeowClient adapts whatsmeow to Client. After a logout the device row is gone for good, so the
// adapter swaps in a fresh device and client to allow pairing again.
type whatsmeowClient struct {
	container *sqlstore.Container
	logger    waLog.Logger
	lifetime  context.Context
	cancel    context.CancelFunc
	events    map[reflect.Type]func(any)

	mu       sync.RWMutex
	client   *whatsmeow.Client
	titles   *titleResolver
	listener Listener
}

func newWhatsmeowClient(ctx context.Context, db *sql.DB) (*whatsmeowClient, error) {
	osInfoOnce.Do(func() { store.SetOSInfo("Fagulha", [3]uint32{0, 1, 0}) })
	logger := newStderrLogger("WHATSAPP")
	container := sqlstore.NewWithDB(db, database.DriverName, logger.Sub("Store"))
	if err := container.Upgrade(ctx); err != nil {
		return nil, fmt.Errorf("erro ao preparar tabelas de sessão do WhatsApp: %w", err)
	}
	device, err := container.GetFirstDevice(ctx)
	if err != nil {
		return nil, fmt.Errorf("erro ao ler sessão do WhatsApp: %w", err)
	}
	lifetime, cancel := context.WithCancel(context.Background())
	c := &whatsmeowClient{container: container, logger: logger, lifetime: lifetime, cancel: cancel, listener: noopListener{}}
	c.events = c.buildEventHandlers()
	c.useDevice(device)
	return c, nil
}

func (c *whatsmeowClient) useDevice(device *store.Device) {
	client := whatsmeow.NewClient(device, c.logger.Sub("Client"))
	client.AddEventHandler(c.handleEvent)
	c.mu.Lock()
	defer c.mu.Unlock()
	c.client = client
	c.titles = newTitleResolver(client)
}

func (c *whatsmeowClient) current() *whatsmeow.Client {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.client
}

func (c *whatsmeowClient) currentTitles() *titleResolver {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.titles
}

func (c *whatsmeowClient) currentListener() Listener {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.listener
}

func (c *whatsmeowClient) SetListener(listener Listener) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.listener = listener
}

func (c *whatsmeowClient) HasSession() bool {
	return c.current().Store.ID != nil
}

func (c *whatsmeowClient) Account() *domain.Account {
	device := c.current().Store
	if device.ID == nil {
		return nil
	}
	return &domain.Account{ID: device.ID.ToNonAD().String(), Name: device.PushName}
}

func (c *whatsmeowClient) Connect() error {
	if err := c.preparePairing(); err != nil {
		return err
	}
	if err := c.current().Connect(); err != nil {
		c.discardPairing()
		return fmt.Errorf("erro ao conectar no WhatsApp: %w", err)
	}
	return nil
}

// discardPairing drops the client of a failed pairing attempt: its QR handler stays registered inside
// whatsmeow and would emit duplicated codes on the next attempt.
func (c *whatsmeowClient) discardPairing() {
	if c.HasSession() {
		return
	}
	c.replaceDevice()
}

// preparePairing must run before Connect: whatsmeow only emits QR codes to a channel opened earlier.
func (c *whatsmeowClient) preparePairing() error {
	if c.HasSession() {
		return nil
	}
	items, err := c.current().GetQRChannel(c.lifetime)
	if err != nil {
		return fmt.Errorf("erro ao abrir canal de QR: %w", err)
	}
	go c.watchQR(items)
	return nil
}

func (c *whatsmeowClient) watchQR(items <-chan whatsmeow.QRChannelItem) {
	handlers := map[string]func(whatsmeow.QRChannelItem){
		whatsmeow.QRChannelEventCode:            func(item whatsmeow.QRChannelItem) { c.currentListener().OnQR(item.Code) },
		whatsmeow.QRChannelSuccess.Event:        func(whatsmeow.QRChannelItem) {},
		whatsmeow.QRChannelEventPasskeyRequest:  func(whatsmeow.QRChannelItem) {},
		whatsmeow.QRChannelEventPasskeyResponse: func(whatsmeow.QRChannelItem) {},
	}
	for item := range items {
		handle, found := handlers[item.Event]
		if !found {
			log.Printf("[SERVICE] pareamento do WhatsApp terminou sem sucesso: %s", item.Event)
			c.currentListener().OnPairingFailed()
			continue
		}
		handle(item)
	}
}

func (c *whatsmeowClient) Disconnect() {
	c.current().Disconnect()
}

func (c *whatsmeowClient) Logout(ctx context.Context) error {
	if !c.HasSession() {
		return nil
	}
	if err := c.unlinkDevice(ctx); err != nil {
		return err
	}
	c.replaceDevice()
	return nil
}

// unlinkDevice tells the phone when online; offline it can only forget the local keys.
func (c *whatsmeowClient) unlinkDevice(ctx context.Context) error {
	client := c.current()
	if !client.IsConnected() {
		return wrapLogout(client.Store.Delete(ctx))
	}
	return wrapLogout(client.Logout(ctx))
}

func wrapLogout(err error) error {
	if err != nil {
		return fmt.Errorf("erro ao desvincular aparelho do WhatsApp: %w", err)
	}
	return nil
}

func (c *whatsmeowClient) replaceDevice() {
	c.current().Disconnect()
	c.useDevice(c.container.NewDevice())
}

func (c *whatsmeowClient) SendText(ctx context.Context, text chat.OutgoingText) (chat.SentMessage, error) {
	chatJID, err := parseChatJID(text.ChatID)
	if err != nil {
		return chat.SentMessage{}, err
	}
	resp, err := c.current().SendMessage(ctx, chatJID, buildTextMessage(text))
	if err != nil {
		return chat.SentMessage{}, fmt.Errorf("erro ao enviar mensagem pelo WhatsApp: %w", err)
	}
	return chat.SentMessage{
		ID:        resp.ID,
		Timestamp: resp.Timestamp.UnixMilli(),
		SenderID:  c.ownID(),
		ChatKind:  chatKindOf(chatJID),
	}, nil
}

func (c *whatsmeowClient) ownID() string {
	account := c.Account()
	if account == nil {
		return ""
	}
	return account.ID
}

func parseChatJID(raw string) (types.JID, error) {
	jid, err := types.ParseJID(raw)
	if err != nil || jid.User == "" || !validChatServers[jid.Server] {
		return types.JID{}, protocol.NewError(protocol.CodeInvalidRequest, "Conversa inválida. Atualize a lista e tente de novo.")
	}
	return jid, nil
}

// MarkRead skips own messages: WhatsApp has nothing to acknowledge for them.
func (c *whatsmeowClient) MarkRead(ctx context.Context, msg domain.Message) error {
	if msg.FromMe {
		return nil
	}
	chatJID, err := parseChatJID(msg.ChatID)
	if err != nil {
		return err
	}
	sender, err := types.ParseJID(msg.SenderID)
	if err != nil {
		return fmt.Errorf("erro ao ler remetente %s: %w", msg.SenderID, err)
	}
	if err := c.current().MarkRead(ctx, []types.MessageID{msg.ID}, time.Now(), chatJID, sender); err != nil {
		return fmt.Errorf("erro ao enviar confirmação de leitura: %w", err)
	}
	return nil
}

func (c *whatsmeowClient) Close() error {
	c.cancel()
	c.current().Disconnect()
	if err := c.container.Close(); err != nil {
		return fmt.Errorf("erro ao fechar banco do WhatsApp: %w", err)
	}
	return nil
}

func (c *whatsmeowClient) buildEventHandlers() map[reflect.Type]func(any) {
	handlers := map[reflect.Type]func(any){}
	bind(handlers, func(*events.Connected) { c.currentListener().OnConnected() })
	bind(handlers, func(*events.Disconnected) { c.currentListener().OnDisconnected() })
	bind(handlers, c.onLoggedOut)
	bind(handlers, c.onMessage)
	bind(handlers, c.onHistorySync)
	return handlers
}

func bind[T any](handlers map[reflect.Type]func(any), handle func(T)) {
	handlers[reflect.TypeFor[T]()] = func(evt any) { handle(evt.(T)) }
}

func (c *whatsmeowClient) handleEvent(evt any) {
	handle, found := c.events[reflect.TypeOf(evt)]
	if !found {
		return
	}
	handle(evt)
}

// onLoggedOut swaps the device on another goroutine: this runs inside the event loop of the client
// being replaced.
func (c *whatsmeowClient) onLoggedOut(*events.LoggedOut) {
	c.currentListener().OnLoggedOut()
	go c.forgetRemoteSession()
}

func (c *whatsmeowClient) forgetRemoteSession() {
	c.deleteLocalSession()
	c.replaceDevice()
}

func (c *whatsmeowClient) deleteLocalSession() {
	if !c.HasSession() {
		return
	}
	if err := c.current().Store.Delete(c.lifetime); err != nil {
		log.Printf("[STORE] erro ao apagar sessão do WhatsApp após logout remoto: %v", err)
	}
}

func (c *whatsmeowClient) onMessage(evt *events.Message) {
	msg, ok := translateMessage(evt)
	if !ok {
		return
	}
	chatJID := evt.Info.Chat.ToNonAD()
	info := history.ChatInfo{
		ID:    msg.ChatID,
		Title: c.currentTitles().resolve(c.lifetime, chatJID, msg),
		Kind:  chatKindOf(chatJID),
	}
	c.currentListener().OnMessage(info, msg)
}

func (c *whatsmeowClient) onHistorySync(evt *events.HistorySync) {
	for _, conversation := range evt.Data.GetConversations() {
		c.importConversation(conversation)
	}
}

func (c *whatsmeowClient) importConversation(conversation *waHistorySync.Conversation) {
	chatJID, err := types.ParseJID(conversation.GetID())
	if err != nil || chatJID.Server == types.BroadcastServer {
		return
	}
	info := history.ChatInfo{
		ID:    chatJID.ToNonAD().String(),
		Title: firstNonEmpty(conversation.GetName(), conversation.GetDisplayName()),
		Kind:  chatKindOf(chatJID),
	}
	msgs := c.parseHistoryMessages(chatJID, conversation.GetMessages())
	c.currentListener().OnHistoryChat(info, int(conversation.GetUnreadCount()), msgs)
}

func (c *whatsmeowClient) parseHistoryMessages(chatJID types.JID, items []*waHistorySync.HistorySyncMsg) []domain.Message {
	msgs := make([]domain.Message, 0, len(items))
	for _, item := range items {
		evt, err := c.current().ParseWebMessage(chatJID, item.GetMessage())
		if err != nil {
			continue
		}
		if msg, ok := translateMessage(evt); ok {
			msgs = append(msgs, msg)
		}
	}
	return msgs
}

// noopListener avoids nil checks before the provider registers itself.
type noopListener struct{}

func (noopListener) OnQR(string)                                           {}
func (noopListener) OnPairingFailed()                                      {}
func (noopListener) OnConnected()                                          {}
func (noopListener) OnDisconnected()                                       {}
func (noopListener) OnLoggedOut()                                          {}
func (noopListener) OnMessage(history.ChatInfo, domain.Message)            {}
func (noopListener) OnHistoryChat(history.ChatInfo, int, []domain.Message) {}
