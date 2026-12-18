package whatsapp

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"net/http"
	"reflect"
	"sync"
	"sync/atomic"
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

	media     *mediaStore
	stickers  *stickerStore
	downloads *http.Client

	// available starts false: nobody sees me online before the app says I am at the computer.
	available atomic.Bool

	mu       sync.RWMutex
	client   *whatsmeow.Client
	names    *nameResolver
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
	media := newMediaStore(db)
	if err := media.Migrate(ctx); err != nil {
		return nil, err
	}
	stickers := newStickerStore(db)
	if err := stickers.Migrate(ctx); err != nil {
		return nil, err
	}
	lifetime, cancel := context.WithCancel(context.Background())
	c := &whatsmeowClient{
		container: container,
		logger:    logger,
		lifetime:  lifetime,
		cancel:    cancel,
		listener:  noopListener{},
		media:     media,
		stickers:  stickers,
		downloads: &http.Client{Timeout: downloadTimeout},
	}
	c.events = c.buildEventHandlers()
	c.useDevice(device)
	return c, nil
}

func (c *whatsmeowClient) useDevice(device *store.Device) {
	client := whatsmeow.NewClient(device, c.logger.Sub("Client"))
	// Favorite stickers, mutes and archives also come from a full sync, not only from later changes.
	client.EmitAppStateEventsOnFullSync = true
	client.AddEventHandler(c.handleEvent)
	book := whatsmeowContactBook{client: client}
	names := newNameResolver(book, book, func() string { return ownNameOf(client.Store) })
	c.mu.Lock()
	defer c.mu.Unlock()
	c.client = client
	c.names = names
}

// ownNameOf is the profile name of this account, or its number while WhatsApp has not sent it.
func ownNameOf(device *store.Device) string {
	if device.PushName != "" || device.ID == nil {
		return device.PushName
	}
	return formatPhone(device.ID.User)
}

func (c *whatsmeowClient) current() *whatsmeow.Client {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.client
}

func (c *whatsmeowClient) currentNames() *nameResolver {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.names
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
	return &domain.Account{ID: device.ID.ToNonAD().String(), Name: ownNameOf(device)}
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
	if err := c.stickers.Clear(ctx); err != nil {
		return err
	}
	return c.media.Clear(ctx)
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
	bind(handlers, c.onConnected)
	bind(handlers, func(*events.Disconnected) { c.currentListener().OnDisconnected() })
	bind(handlers, c.onLoggedOut)
	bind(handlers, c.onMessage)
	bind(handlers, c.onHistorySync)
	bind(handlers, func(evt *events.PushName) { c.renameChatsOf(evt.JID) })
	bind(handlers, func(evt *events.Contact) { c.renameChatsOf(evt.JID) })
	bind(handlers, func(evt *events.BusinessName) { c.renameChatsOf(evt.JID) })
	bind(handlers, c.onGroupInfo)
	bind(handlers, func(evt *events.JoinedGroup) { c.renameGroup(evt.JID, evt.Name) })
	bind(handlers, func(*events.AppStateSyncComplete) { c.currentListener().OnNamesSynced() })
	bind(handlers, func(evt *events.Picture) { c.currentListener().OnPictureChanged(evt.JID.ToNonAD().String()) })
	bind(handlers, c.onReceipt)
	bind(handlers, c.onChatPresence)
	bind(handlers, c.onPresence)
	bind(handlers, c.onMute)
	bind(handlers, c.onArchive)
	bind(handlers, c.onUnarchiveChatsSetting)
	bind(handlers, c.onMarkChatAsRead)
	bind(handlers, c.onAppState)
	bind(handlers, func(*events.PushNameSetting) { go c.announcePresence() })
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
	if err := c.media.Clear(c.lifetime); err != nil {
		log.Printf("[ERROR] erro ao apagar dados de mídia após logout remoto: %v", err)
	}
	if err := c.stickers.Clear(c.lifetime); err != nil {
		log.Printf("[ERROR] erro ao apagar figurinhas após logout remoto: %v", err)
	}
}

func (c *whatsmeowClient) onMessage(evt *events.Message) {
	if c.applyUpdate(evt) {
		return
	}
	msg, ok := c.translate(evt)
	if !ok {
		return
	}
	info := c.currentNames().resolveChat(c.lifetime, evt.Info.Chat, titleHintOf(evt.Info))
	c.currentListener().OnMessage(info, msg)
	c.unarchiveOnArrival(msg)
	c.notifyStickerUsed(msg.Media)
}

// notifyStickerUsed: a sticker sent or received joins the recent ones.
func (c *whatsmeowClient) notifyStickerUsed(media *domain.Media) {
	if media == nil || media.Kind != domain.MediaKindSticker {
		return
	}
	c.currentListener().OnStickersChanged()
}

// translate converts the message, names its sender and keeps what is needed to download its file.
func (c *whatsmeowClient) translate(evt *events.Message) (domain.Message, bool) {
	msg, ok := translateMessage(evt)
	if !ok {
		return msg, false
	}
	msg.ChatID = c.currentNames().canonicalChat(c.lifetime, evt.Info.Chat).String()
	msg.SenderName = c.currentNames().resolveSender(c.lifetime, evt.Info)
	msg.Reactions = c.historyReactions(evt)
	if err := c.media.Save(c.lifetime, msg.ChatID, msg.ID, evt.Message); err != nil {
		log.Printf("[ERROR] erro ao guardar dados de download de %s: %v", msg.ID, err)
	}
	return msg, true
}

// titleHintOf: the push name of a message names a direct chat with someone else; in a group it is the
// sender, and on my own message it is mine.
func titleHintOf(info types.MessageInfo) string {
	if info.IsFromMe || chatKindOf(info.Chat) != domain.ChatKindDirect {
		return ""
	}
	return info.PushName
}

func (c *whatsmeowClient) onConnected(*events.Connected) {
	c.currentListener().OnConnected()
	go c.announcePresence()
	go c.syncGroupNames()
	go c.resyncAppStateOnce()
}

// syncGroupNames fills the group cache in one call, so chats saved without name get theirs.
func (c *whatsmeowClient) syncGroupNames() {
	groups, err := c.current().GetJoinedGroups(c.lifetime)
	if err != nil {
		log.Printf("[SERVICE] erro ao listar grupos do WhatsApp: %v", err)
		return
	}
	names := c.currentNames()
	for _, group := range groups {
		names.rememberGroup(group.JID, group.Name)
	}
	c.currentListener().OnNamesSynced()
}

// renameChatsOf names again the chats of a person under both ids, LID and phone number.
func (c *whatsmeowClient) renameChatsOf(jid types.JID) {
	names := c.currentNames()
	for _, id := range names.identitiesOf(c.lifetime, jid.ToNonAD()) {
		c.currentListener().OnChatRenamed(names.resolveChat(c.lifetime, id, ""))
	}
}

func (c *whatsmeowClient) onGroupInfo(evt *events.GroupInfo) {
	if evt.Name == nil {
		return
	}
	c.renameGroup(evt.JID, evt.Name.Name)
}

func (c *whatsmeowClient) renameGroup(jid types.JID, name string) {
	names := c.currentNames()
	names.rememberGroup(jid, name)
	c.currentListener().OnChatRenamed(names.resolveChat(c.lifetime, jid, ""))
}

// ResolveChat names a chat already in the history, without a message to take a hint from.
func (c *whatsmeowClient) ResolveChat(ctx context.Context, info history.ChatInfo) history.ChatInfo {
	jid, err := parseChatJID(info.ID)
	if err != nil {
		return history.ChatInfo{ID: info.ID}
	}
	return c.currentNames().resolveChat(ctx, jid, "")
}

func (c *whatsmeowClient) CanonicalChatID(ctx context.Context, chatID string) string {
	jid, err := types.ParseJID(chatID)
	if err != nil {
		return chatID
	}
	return c.currentNames().canonicalChat(ctx, jid).String()
}

func (c *whatsmeowClient) MoveChatData(ctx context.Context, fromID, intoID string) error {
	return c.media.MoveChat(ctx, fromID, intoID)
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
	hint := firstNonEmpty(conversation.GetName(), conversation.GetDisplayName())
	info := c.currentNames().resolveChat(c.lifetime, chatJID, hint)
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
		if msg, ok := c.translate(evt); ok {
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
func (noopListener) OnChatRead(string)                                     {}
func (noopListener) OnMessage(history.ChatInfo, domain.Message)            {}
func (noopListener) OnHistoryChat(history.ChatInfo, int, []domain.Message) {}
func (noopListener) OnChatRenamed(history.ChatInfo)                        {}
func (noopListener) OnNamesSynced()                                        {}
func (noopListener) OnPictureChanged(string)                               {}
func (noopListener) OnMessageChanged(string, string, chat.MessageChange)   {}
func (noopListener) OnTyping(domain.Typing)                                {}
func (noopListener) OnPresence(domain.Presence)                            {}
func (noopListener) OnChatMuted(string, int64)                             {}
func (noopListener) OnChatArchived(string, bool)                           {}
func (noopListener) OnStickersChanged()                                    {}
