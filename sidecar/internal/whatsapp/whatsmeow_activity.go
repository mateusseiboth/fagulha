package whatsapp

import (
	"context"
	"log"
	"time"

	"go.mau.fi/whatsmeow/appstate"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waSyncAction"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

// appStateResyncFlag marks the one full app state sync that brings back what earlier versions ignored
// (favorite stickers, mutes, archives, "Keep chats archived"). Bump the suffix to force another one.
const appStateResyncFlag = "appstate_full_sync_v2"

// keepChatsArchivedFlag is "Keep chats archived" of the account. Unset is the WhatsApp default: a new
// message brings an archived chat back.
const keepChatsArchivedFlag = "keep_chats_archived"

// receiptStatuses: a played voice note was read too. Receipts of other kinds say nothing about mine.
var receiptStatuses = map[types.ReceiptType]domain.MessageStatus{
	types.ReceiptTypeDelivered: domain.StatusDelivered,
	types.ReceiptTypeRead:      domain.StatusRead,
	types.ReceiptTypePlayed:    domain.StatusRead,
}

type chatPresenceKey struct {
	state types.ChatPresence
	media types.ChatPresenceMedia
}

var typingStates = map[chatPresenceKey]domain.TypingState{
	{types.ChatPresenceComposing, types.ChatPresenceMediaText}:  domain.TypingComposing,
	{types.ChatPresenceComposing, types.ChatPresenceMediaAudio}: domain.TypingRecording,
	{types.ChatPresencePaused, types.ChatPresenceMediaText}:     domain.TypingPaused,
	{types.ChatPresencePaused, types.ChatPresenceMediaAudio}:    domain.TypingPaused,
}

// protocolChanges: protocol messages that change a message already shown instead of being shown.
var protocolChanges = map[waE2E.ProtocolMessage_Type]func(*waE2E.ProtocolMessage) chat.MessageChange{
	waE2E.ProtocolMessage_REVOKE: func(*waE2E.ProtocolMessage) chat.MessageChange { return chat.ChangeDeleted() },
	waE2E.ProtocolMessage_MESSAGE_EDIT: func(pm *waE2E.ProtocolMessage) chat.MessageChange {
		return chat.ChangeText(firstText(pm.GetEditedMessage(), quoteExtractors))
	},
}

// chatIDsOf lists every id a chat may be stored under: a person has a LID and a phone number chat.
func (c *whatsmeowClient) chatIDsOf(jid types.JID) []string {
	jid = jid.ToNonAD()
	if jid.IsEmpty() {
		return nil
	}
	if chatKindOf(jid) != domain.ChatKindDirect {
		return []string{jid.String()}
	}
	identities := c.currentNames().identitiesOf(c.lifetime, jid)
	ids := make([]string, 0, len(identities))
	for _, identity := range identities {
		ids = append(ids, identity.String())
	}
	return ids
}

func (c *whatsmeowClient) changeMessage(chatJID types.JID, messageID string, change chat.MessageChange) {
	for _, chatID := range c.chatIDsOf(chatJID) {
		c.currentListener().OnMessageChanged(chatID, messageID, change)
	}
}

// applyUpdate consumes the messages that change another one: reactions, edits and deletions.
func (c *whatsmeowClient) applyUpdate(evt *events.Message) bool {
	return c.applyReaction(evt) || c.applyProtocol(evt)
}

func (c *whatsmeowClient) applyReaction(evt *events.Message) bool {
	reaction := evt.Message.GetReactionMessage()
	if reaction == nil {
		return false
	}
	target := reaction.GetKey().GetID()
	if target == "" {
		return true
	}
	c.changeMessage(evt.Info.Chat, target, chat.ChangeReaction(domain.Reaction{
		Emoji:      reaction.GetText(),
		SenderID:   evt.Info.Sender.ToNonAD().String(),
		SenderName: c.currentNames().resolveSender(c.lifetime, evt.Info),
		FromMe:     evt.Info.IsFromMe,
	}))
	return true
}

func (c *whatsmeowClient) applyProtocol(evt *events.Message) bool {
	pm := evt.Message.GetProtocolMessage()
	if pm == nil {
		return false
	}
	build, found := protocolChanges[pm.GetType()]
	if !found {
		return false
	}
	if target := pm.GetKey().GetID(); target != "" {
		c.changeMessage(evt.Info.Chat, target, build(pm))
	}
	return true
}

// historyReactions reads the reactions a history sync copy carries, naming who reacted.
func (c *whatsmeowClient) historyReactions(evt *events.Message) []domain.Reaction {
	stored := evt.SourceWebMsg.GetReactions()
	reactions := make([]domain.Reaction, 0, len(stored))
	for _, reaction := range stored {
		if reaction.GetText() == "" {
			continue
		}
		key := reaction.GetKey()
		sender, _ := types.ParseJID(firstNonEmpty(key.GetParticipant(), key.GetRemoteJID()))
		source := types.MessageSource{Sender: sender, IsFromMe: key.GetFromMe()}
		reactions = append(reactions, domain.Reaction{
			Emoji:      reaction.GetText(),
			SenderID:   sender.ToNonAD().String(),
			SenderName: c.currentNames().resolveSender(c.lifetime, types.MessageInfo{MessageSource: source}),
			FromMe:     key.GetFromMe(),
		})
	}
	if len(reactions) == 0 {
		return nil
	}
	return reactions
}

func (c *whatsmeowClient) onReceipt(evt *events.Receipt) {
	status, tracked := receiptStatuses[evt.Type]
	if !tracked || evt.IsFromMe {
		return
	}
	for _, id := range evt.MessageIDs {
		c.changeMessage(evt.Chat, id, chat.ChangeStatus(status))
	}
}

func (c *whatsmeowClient) onChatPresence(evt *events.ChatPresence) {
	state, known := typingStates[chatPresenceKey{evt.State, evt.Media}]
	if !known || evt.IsFromMe {
		return
	}
	typing := domain.Typing{
		SenderID:   evt.Sender.ToNonAD().String(),
		SenderName: c.currentNames().resolveSender(c.lifetime, types.MessageInfo{MessageSource: evt.MessageSource}),
		State:      state,
	}
	for _, chatID := range c.chatIDsOf(evt.Chat) {
		typing.ChatID = chatID
		c.currentListener().OnTyping(typing)
	}
}

func (c *whatsmeowClient) onPresence(evt *events.Presence) {
	presence := domain.Presence{Online: !evt.Unavailable, LastSeen: epochMillisOf(evt.LastSeen)}
	for _, chatID := range c.chatIDsOf(evt.From) {
		presence.ChatID = chatID
		c.currentListener().OnPresence(presence)
	}
}

// epochMillisOf: a hidden last seen comes as the zero time and is left out.
func epochMillisOf(at time.Time) int64 {
	if at.IsZero() {
		return 0
	}
	return at.UnixMilli()
}

func (c *whatsmeowClient) onMute(evt *events.Mute) {
	until := mutedUntilOf(evt.Action)
	for _, chatID := range c.chatIDsOf(evt.JID) {
		c.currentListener().OnChatMuted(chatID, until)
	}
}

// mutedUntilOf follows whatsmeow: a negative end means muted forever.
func mutedUntilOf(action *waSyncAction.MuteAction) int64 {
	if !action.GetMuted() {
		return 0
	}
	if action.GetMuteEndTimestamp() < 0 {
		return history.MutedForever
	}
	return action.GetMuteEndTimestamp()
}

func (c *whatsmeowClient) onArchive(evt *events.Archive) {
	for _, chatID := range c.chatIDsOf(evt.JID) {
		c.currentListener().OnChatArchived(chatID, evt.Action.GetArchived())
	}
}

// onUnarchiveChatsSetting keeps "Keep chats archived", changed on the phone or read by a full sync.
func (c *whatsmeowClient) onUnarchiveChatsSetting(evt *events.UnarchiveChatsSetting) {
	keep := !evt.Action.GetUnarchiveChats()
	if err := c.stickers.SaveFlag(c.lifetime, keepChatsArchivedFlag, keep); err != nil {
		log.Printf("[STORE] erro ao guardar \"manter conversas arquivadas\" do WhatsApp: %v", err)
	}
}

// unarchiveOnArrival: each device brings an archived chat back by itself when someone writes, so no
// archive event comes for it. "Keep chats archived" turns that off; my own messages never count.
func (c *whatsmeowClient) unarchiveOnArrival(msg domain.Message) {
	if msg.FromMe || c.stickers.IsFlagSet(c.lifetime, keepChatsArchivedFlag) {
		return
	}
	c.currentListener().OnChatArchived(msg.ChatID, false)
}

// onMarkChatAsRead: read on the phone clears here too; "mark as unread" is left to the phone.
func (c *whatsmeowClient) onMarkChatAsRead(evt *events.MarkChatAsRead) {
	if !evt.Action.GetRead() {
		return
	}
	c.currentListener().OnChatRead(c.currentNames().canonicalChat(c.lifetime, evt.JID).String())
}

// onAppState keeps the favorite stickers; whatsmeow has no typed event for them.
func (c *whatsmeowClient) onAppState(evt *events.AppState) {
	if len(evt.Index) < 2 || evt.Index[0] != appstate.IndexFavoriteSticker || evt.GetStickerAction() == nil {
		return
	}
	if err := c.stickers.SaveFavorite(c.lifetime, evt.Index[1], evt.GetStickerAction(), evt.GetTimestamp()); err != nil {
		log.Printf("[ERROR] erro ao guardar figurinha favorita: %v", err)
		return
	}
	c.currentListener().OnStickersChanged()
}

// presences: WhatsApp only knows online or not; away and busy both hide the online mark.
var presences = map[bool]types.Presence{
	true:  types.PresenceAvailable,
	false: types.PresenceUnavailable,
}

func presenceOf(available bool) types.Presence {
	return presences[available]
}

func (c *whatsmeowClient) isAvailable() bool {
	return c.available.Load()
}

// SetAvailable remembers the choice and announces it now when connected. While unavailable WhatsApp
// sends neither presence nor typing of the contacts, as with its own apps in the background.
func (c *whatsmeowClient) SetAvailable(_ context.Context, available bool) error {
	c.available.Store(available)
	c.announcePresence()
	return nil
}

func (c *whatsmeowClient) announcePresence() {
	if !c.isOnline() {
		return
	}
	if err := c.current().SendPresence(c.lifetime, presenceOf(c.isAvailable())); err != nil {
		log.Printf("[SERVICE] erro ao anunciar presença no WhatsApp: %v", err)
	}
}

// resyncAppStateOnce fetches every app state collection from scratch once per account, so favorites,
// mutes and archives synced before this version also arrive as events.
func (c *whatsmeowClient) resyncAppStateOnce() {
	if !c.isOnline() || c.stickers.IsFlagSet(c.lifetime, appStateResyncFlag) {
		return
	}
	for _, name := range appstate.AllPatchNames {
		if err := c.current().FetchAppState(c.lifetime, name, true, false); err != nil {
			log.Printf("[SERVICE] erro ao sincronizar estado %s do WhatsApp: %v", name, err)
			return
		}
	}
	if err := c.stickers.SetFlag(c.lifetime, appStateResyncFlag); err != nil {
		log.Printf("[STORE] erro ao marcar sincronização do WhatsApp: %v", err)
	}
}

// isOnline: whatsmeow keeps its stores closed and its socket down before pairing.
func (c *whatsmeowClient) isOnline() bool {
	return c.HasSession() && c.current().IsConnected()
}
