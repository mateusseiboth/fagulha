package telegram

import (
	"context"
	"fmt"
	"log"
	"strconv"
	"time"

	"github.com/gotd/td/tg"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// onlineRefresh: Telegram drops the online mark after about five minutes without a refresh.
const onlineRefresh = 4 * time.Minute

var typingActions = map[uint32]domain.TypingState{
	tg.SendMessageTypingActionTypeID:      domain.TypingComposing,
	tg.SendMessageRecordAudioActionTypeID: domain.TypingRecording,
	tg.SendMessageRecordRoundActionTypeID: domain.TypingRecording,
	tg.SendMessageCancelActionTypeID:      domain.TypingPaused,
}

// userStatuses: "recently", "last week" and "last month" are offline without a time to show.
var userStatuses = map[uint32]func(tg.UserStatusClass) (bool, int64){
	tg.UserStatusOnlineTypeID: func(tg.UserStatusClass) (bool, int64) { return true, 0 },
	tg.UserStatusOfflineTypeID: func(s tg.UserStatusClass) (bool, int64) {
		return false, int64(s.(*tg.UserStatusOffline).WasOnline) * 1000
	},
}

func buildPresence(chatID string, status tg.UserStatusClass) domain.Presence {
	presence := domain.Presence{ChatID: chatID}
	if status == nil {
		return presence
	}
	if read, known := userStatuses[status.TypeID()]; known {
		presence.Online, presence.LastSeen = read(status)
	}
	return presence
}

func (c *gotdClient) registerActivityHandlers() {
	c.dispatcher.OnUserTyping(c.handleUserTyping)
	c.dispatcher.OnChatUserTyping(c.handleChatUserTyping)
	c.dispatcher.OnChannelUserTyping(c.handleChannelUserTyping)
	c.dispatcher.OnUserStatus(c.handleUserStatus)
	c.dispatcher.OnEditMessage(c.handleEditMessage)
	c.dispatcher.OnEditChannelMessage(c.handleEditChannelMessage)
	c.dispatcher.OnDeleteMessages(c.handleDeleteMessages)
	c.dispatcher.OnDeleteChannelMessages(c.handleDeleteChannelMessages)
	c.dispatcher.OnMessageReactions(c.handleMessageReactions)
	c.dispatcher.OnReadHistoryOutbox(c.handleReadHistoryOutbox)
	c.dispatcher.OnReadChannelOutbox(c.handleReadChannelOutbox)
	c.dispatcher.OnNotifySettings(c.handleNotifySettings)
	c.dispatcher.OnFolderPeers(c.handleFolderPeers)
	c.registerStickerHandlers()
}

func (c *gotdClient) emitTyping(e tg.Entities, chatID string, from tg.PeerClass, action tg.SendMessageActionClass) {
	if action == nil {
		return
	}
	state, known := typingActions[action.TypeID()]
	senderID := peerKeyOf(from)
	if !known || senderID == "" || senderID == c.selfID() {
		return
	}
	typing := domain.Typing{ChatID: chatID, SenderID: senderID, SenderName: c.resolveName(senderID, e), State: state}
	c.currentListener().OnTyping(typing)
}

func (c *gotdClient) handleUserTyping(_ context.Context, e tg.Entities, update *tg.UpdateUserTyping) error {
	user := &tg.PeerUser{UserID: update.UserID}
	c.emitTyping(e, peerKeyOf(user), user, update.Action)
	return nil
}

func (c *gotdClient) handleChatUserTyping(_ context.Context, e tg.Entities, update *tg.UpdateChatUserTyping) error {
	c.emitTyping(e, buildChatID(peerTypeChat, update.ChatID), update.FromID, update.Action)
	return nil
}

func (c *gotdClient) handleChannelUserTyping(_ context.Context, e tg.Entities, update *tg.UpdateChannelUserTyping) error {
	c.emitTyping(e, buildChatID(peerTypeChannel, update.ChannelID), update.FromID, update.Action)
	return nil
}

func (c *gotdClient) handleUserStatus(_ context.Context, _ tg.Entities, update *tg.UpdateUserStatus) error {
	c.currentListener().OnPresence(buildPresence(buildChatID(peerTypeUser, update.UserID), update.Status))
	return nil
}

func (c *gotdClient) handleEditMessage(ctx context.Context, e tg.Entities, update *tg.UpdateEditMessage) error {
	c.receiveEdit(ctx, e, update.Message)
	return nil
}

func (c *gotdClient) handleEditChannelMessage(ctx context.Context, e tg.Entities, update *tg.UpdateEditChannelMessage) error {
	c.receiveEdit(ctx, e, update.Message)
	return nil
}

// receiveEdit: Telegram sends the whole message again; it replaces text, marks and reactions.
func (c *gotdClient) receiveEdit(ctx context.Context, e tg.Entities, messageClass tg.MessageClass) {
	c.savePeers(ctx, e)
	msg, ok := translateMessageClass(messageClass, e, c.currentSelf())
	if !ok {
		return
	}
	c.currentListener().OnMessageChanged(msg.ChatID, msg.ID, chat.ChangeContent(msg))
}

func (c *gotdClient) handleDeleteMessages(_ context.Context, _ tg.Entities, update *tg.UpdateDeleteMessages) error {
	c.markDeleted("", update.Messages)
	return nil
}

func (c *gotdClient) handleDeleteChannelMessages(_ context.Context, _ tg.Entities, update *tg.UpdateDeleteChannelMessages) error {
	c.markDeleted(buildChatID(peerTypeChannel, update.ChannelID), update.Messages)
	return nil
}

func (c *gotdClient) markDeleted(chatID string, ids []int) {
	for _, id := range ids {
		c.currentListener().OnMessageChanged(chatID, strconv.Itoa(id), chat.ChangeDeleted())
	}
}

func (c *gotdClient) handleMessageReactions(_ context.Context, e tg.Entities, update *tg.UpdateMessageReactions) error {
	reactions := translateReactions(update.Reactions, e, c.currentSelf())
	c.currentListener().OnMessageChanged(peerKeyOf(update.Peer), strconv.Itoa(update.MsgID), chat.ChangeReactions(reactions))
	return nil
}

func (c *gotdClient) handleReadHistoryOutbox(_ context.Context, _ tg.Entities, update *tg.UpdateReadHistoryOutbox) error {
	c.currentListener().OnOutboxRead(peerKeyOf(update.Peer), update.MaxID)
	return nil
}

func (c *gotdClient) handleReadChannelOutbox(_ context.Context, _ tg.Entities, update *tg.UpdateReadChannelOutbox) error {
	c.currentListener().OnOutboxRead(buildChatID(peerTypeChannel, update.ChannelID), update.MaxID)
	return nil
}

func (c *gotdClient) handleNotifySettings(_ context.Context, _ tg.Entities, update *tg.UpdateNotifySettings) error {
	notifyPeer, ok := update.Peer.(*tg.NotifyPeer)
	if !ok {
		return nil
	}
	c.currentListener().OnChatMuted(peerKeyOf(notifyPeer.Peer), buildMutedUntil(update.NotifySettings, time.Now()))
	return nil
}

func (c *gotdClient) handleFolderPeers(_ context.Context, _ tg.Entities, update *tg.UpdateFolderPeers) error {
	for _, folderPeer := range update.FolderPeers {
		c.currentListener().OnChatArchived(peerKeyOf(folderPeer.Peer), folderPeer.FolderID == archiveFolderID)
	}
	return nil
}

func (c *gotdClient) isAvailable() bool {
	return c.available.Load()
}

// SetAvailable remembers the choice and tells Telegram now when connected. Telegram keeps the online
// mark for minutes after the last refresh, so going away has to be said, not just left unrefreshed.
func (c *gotdClient) SetAvailable(ctx context.Context, available bool) error {
	c.available.Store(available)
	api, authorized := c.authorizedAPI()
	if !authorized {
		return nil
	}
	return c.announcePresence(ctx, api)
}

// authorizedAPI is the API of a running connection with a logged account; presence needs both.
func (c *gotdClient) authorizedAPI() (*tg.Client, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.run == nil || !c.run.isAuthorized() {
		return nil, false
	}
	return c.run.client.API(), true
}

func (c *gotdClient) announcePresence(ctx context.Context, api *tg.Client) error {
	if _, err := api.AccountUpdateStatus(ctx, !c.isAvailable()); err != nil {
		return fmt.Errorf("erro ao anunciar presença no Telegram: %w", err)
	}
	return nil
}

// keepPresence announces my presence now and refreshes it while the connection lives, as the official
// apps do while open; without the refresh an available account drops to offline.
func (c *gotdClient) keepPresence(ctx context.Context, api *tg.Client) {
	ticker := time.NewTicker(onlineRefresh)
	defer ticker.Stop()
	for {
		if err := c.announcePresence(ctx, api); err != nil && ctx.Err() == nil {
			log.Printf("[SERVICE] %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// rememberNames keeps the names of every peer seen, for updates that come without entities (typing).
func (c *gotdClient) rememberNames(e tg.Entities) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for id, user := range e.Users {
		c.rememberName(buildChatID(peerTypeUser, id), buildUserName(user))
	}
	for id, group := range e.Chats {
		c.rememberName(buildChatID(peerTypeChat, id), group.Title)
	}
	for id, channel := range e.Channels {
		c.rememberName(buildChatID(peerTypeChannel, id), channel.Title)
	}
}

func (c *gotdClient) rememberName(key, name string) {
	if name != "" {
		c.names[key] = name
	}
}

// resolveName: the entities of the update first, then a name seen before, then the fallback.
func (c *gotdClient) resolveName(key string, e tg.Entities) string {
	info := chatInfoOf(key, e)
	if !info.IsFallbackTitle {
		return info.Title
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return firstNonEmpty(c.names[key], info.Title)
}
