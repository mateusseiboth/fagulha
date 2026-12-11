package telegram

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/gotd/td/tg"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

// Chat ids carry the peer type ("user:5", "chat:3", "channel:9") because Telegram ids are only unique
// within a type.
const (
	peerTypeUser    = "user"
	peerTypeChat    = "chat"
	peerTypeChannel = "channel"
)

func buildChatID(peerType string, id int64) string {
	return peerType + ":" + strconv.FormatInt(id, 10)
}

var peerKeyBuilders = map[uint32]func(tg.PeerClass) string{
	tg.PeerUserTypeID:    func(p tg.PeerClass) string { return buildChatID(peerTypeUser, p.(*tg.PeerUser).UserID) },
	tg.PeerChatTypeID:    func(p tg.PeerClass) string { return buildChatID(peerTypeChat, p.(*tg.PeerChat).ChatID) },
	tg.PeerChannelTypeID: func(p tg.PeerClass) string { return buildChatID(peerTypeChannel, p.(*tg.PeerChannel).ChannelID) },
}

func peerKeyOf(peer tg.PeerClass) string {
	if peer == nil {
		return ""
	}
	build, found := peerKeyBuilders[peer.TypeID()]
	if !found {
		return ""
	}
	return build(peer)
}

var knownPeerTypes = map[string]bool{peerTypeUser: true, peerTypeChat: true, peerTypeChannel: true}

func parseChatID(chatID string) (string, int64, error) {
	peerType, rawID, found := strings.Cut(chatID, ":")
	if !found || !knownPeerTypes[peerType] {
		return "", 0, fmt.Errorf("id de conversa %q: %w", chatID, ErrUnknownChat)
	}
	id, err := strconv.ParseInt(rawID, 10, 64)
	if err != nil {
		return "", 0, fmt.Errorf("id de conversa %q: %w", chatID, ErrUnknownChat)
	}
	return peerType, id, nil
}

var chatDescribers = map[string]func(key string, id int64, e tg.Entities) history.ChatInfo{
	peerTypeUser: func(key string, id int64, e tg.Entities) history.ChatInfo {
		return history.ChatInfo{ID: key, Title: buildUserName(e.Users[id]), Kind: domain.ChatKindDirect}
	},
	peerTypeChat: func(key string, id int64, e tg.Entities) history.ChatInfo {
		return history.ChatInfo{ID: key, Title: e.Chats[id].GetTitle(), Kind: domain.ChatKindGroup}
	},
	peerTypeChannel: func(key string, id int64, e tg.Entities) history.ChatInfo {
		channel := e.Channels[id]
		return history.ChatInfo{ID: key, Title: channel.GetTitle(), Kind: channelKindOf(channel)}
	},
}

// chatInfoOf describes a chat from the entities that came with an update or a list. An unknown peer
// gets an empty title, which keeps the title already in the history.
func chatInfoOf(key string, e tg.Entities) history.ChatInfo {
	peerType, id, err := parseChatID(key)
	if err != nil {
		return history.ChatInfo{ID: key, Kind: domain.ChatKindDirect}
	}
	return chatDescribers[peerType](key, id, e)
}

func buildUserName(user *tg.User) string {
	if user == nil {
		return ""
	}
	fullName := strings.TrimSpace(user.FirstName + " " + user.LastName)
	return firstNonEmpty(fullName, user.Username, user.Phone)
}

// channelKindOf: supergroups are channels on the wire but groups for the user.
func channelKindOf(channel *tg.Channel) domain.ChatKind {
	if channel != nil && channel.Megagroup {
		return domain.ChatKindGroup
	}
	return domain.ChatKindChannel
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}

func translateMessageClass(m tg.MessageClass, e tg.Entities, self *domain.Account) (domain.Message, bool) {
	msg, ok := m.(*tg.Message)
	if !ok {
		return domain.Message{}, false
	}
	return translateMessage(msg, e, self)
}

// translateMessage reports false for what this version does not show: no text and no supported media.
func translateMessage(msg *tg.Message, e tg.Entities, self *domain.Account) (domain.Message, bool) {
	media := extractMedia(msg)
	if msg.Message == "" && media == nil {
		return domain.Message{}, false
	}
	senderID, senderName := buildSender(msg, e, self)
	return domain.Message{
		ID:         strconv.Itoa(msg.ID),
		ChatID:     peerKeyOf(msg.PeerID),
		SenderID:   senderID,
		SenderName: senderName,
		FromMe:     msg.Out,
		Timestamp:  int64(msg.Date) * 1000,
		Text:       msg.Message,
		ReplyTo:    extractReplyTo(msg),
		Media:      media,
	}, true
}

// buildSender: private messages and channel posts have no from_id; the peer itself is the sender.
func buildSender(msg *tg.Message, e tg.Entities, self *domain.Account) (string, string) {
	if msg.Out && self != nil {
		return self.ID, self.Name
	}
	key := peerKeyOf(msg.PeerID)
	if from, hasFrom := msg.GetFromID(); hasFrom {
		key = peerKeyOf(from)
	}
	return key, chatInfoOf(key, e).Title
}

func extractReplyTo(msg *tg.Message) *domain.ReplyTo {
	header, hasReply := msg.GetReplyTo()
	if !hasReply {
		return nil
	}
	replyHeader, isMessageReply := header.(*tg.MessageReplyHeader)
	if !isMessageReply {
		return nil
	}
	id, hasID := replyHeader.GetReplyToMsgID()
	if !hasID {
		return nil
	}
	return &domain.ReplyTo{ID: strconv.Itoa(id)}
}

var mediaBuilders = map[uint32]func(tg.MessageMediaClass) *domain.Media{
	tg.MessageMediaPhotoTypeID: func(tg.MessageMediaClass) *domain.Media {
		return &domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg"}
	},
	tg.MessageMediaDocumentTypeID: buildDocumentMedia,
}

func extractMedia(msg *tg.Message) *domain.Media {
	media, hasMedia := msg.GetMedia()
	if !hasMedia {
		return nil
	}
	build, supported := mediaBuilders[media.TypeID()]
	if !supported {
		return nil
	}
	return build(media)
}

func buildDocumentMedia(media tg.MessageMediaClass) *domain.Media {
	documentClass, hasDocument := media.(*tg.MessageMediaDocument).GetDocument()
	if !hasDocument {
		return nil
	}
	document, ok := documentClass.(*tg.Document)
	if !ok {
		return nil
	}
	return &domain.Media{
		Kind:     documentKindOf(document.Attributes),
		Mime:     document.MimeType,
		FileName: documentFileNameOf(document.Attributes),
	}
}

// documentKindPriority: a sticker also has image attributes and a voice note may carry video ones, so
// the most specific kind wins.
var documentKindPriority = []struct {
	typeID uint32
	kind   domain.MediaKind
}{
	{tg.DocumentAttributeStickerTypeID, domain.MediaKindSticker},
	{tg.DocumentAttributeAudioTypeID, domain.MediaKindAudio},
	{tg.DocumentAttributeVideoTypeID, domain.MediaKindVideo},
}

func documentKindOf(attributes []tg.DocumentAttributeClass) domain.MediaKind {
	present := make(map[uint32]bool, len(attributes))
	for _, attribute := range attributes {
		present[attribute.TypeID()] = true
	}
	for _, candidate := range documentKindPriority {
		if present[candidate.typeID] {
			return candidate.kind
		}
	}
	return domain.MediaKindDocument
}

func documentFileNameOf(attributes []tg.DocumentAttributeClass) string {
	for _, attribute := range attributes {
		if fileName, ok := attribute.(*tg.DocumentAttributeFilename); ok {
			return fileName.FileName
		}
	}
	return ""
}

func translateDialogs(dialogs []tg.DialogClass, messages []tg.MessageClass, e tg.Entities, self *domain.Account) []Dialog {
	lastMessages := indexMessages(messages, e, self)
	result := make([]Dialog, 0, len(dialogs))
	for _, dialogClass := range dialogs {
		dialog, ok := dialogClass.(*tg.Dialog)
		if !ok {
			continue
		}
		key := peerKeyOf(dialog.Peer)
		result = append(result, Dialog{
			Chat:        chatInfoOf(key, e),
			Unread:      dialog.UnreadCount,
			LastMessage: lastMessages[key+"/"+strconv.Itoa(dialog.TopMessage)],
		})
	}
	return result
}

func indexMessages(messages []tg.MessageClass, e tg.Entities, self *domain.Account) map[string]*domain.Message {
	index := make(map[string]*domain.Message, len(messages))
	for _, messageClass := range messages {
		msg, ok := translateMessageClass(messageClass, e, self)
		if !ok {
			continue
		}
		index[msg.ChatID+"/"+msg.ID] = &msg
	}
	return index
}

func translateMessages(messages []tg.MessageClass, e tg.Entities, self *domain.Account) []domain.Message {
	result := make([]domain.Message, 0, len(messages))
	for _, messageClass := range messages {
		if msg, ok := translateMessageClass(messageClass, e, self); ok {
			result = append(result, msg)
		}
	}
	return result
}

// peerRecordsOf collects the access hashes needed to talk to these peers later.
func peerRecordsOf(e tg.Entities) []peerRecord {
	records := make([]peerRecord, 0, len(e.Users)+len(e.Chats)+len(e.Channels))
	for id, user := range e.Users {
		records = append(records, peerRecord{ChatID: buildChatID(peerTypeUser, id), Kind: domain.ChatKindDirect, AccessHash: user.AccessHash})
	}
	for id := range e.Chats {
		records = append(records, peerRecord{ChatID: buildChatID(peerTypeChat, id), Kind: domain.ChatKindGroup})
	}
	for id, channel := range e.Channels {
		records = append(records, peerRecord{ChatID: buildChatID(peerTypeChannel, id), Kind: channelKindOf(channel), AccessHash: channel.AccessHash})
	}
	return records
}

var inputPeerBuilders = map[string]func(id, accessHash int64) tg.InputPeerClass{
	peerTypeUser: func(id, accessHash int64) tg.InputPeerClass {
		return &tg.InputPeerUser{UserID: id, AccessHash: accessHash}
	},
	peerTypeChat: func(id, _ int64) tg.InputPeerClass {
		return &tg.InputPeerChat{ChatID: id}
	},
	peerTypeChannel: func(id, accessHash int64) tg.InputPeerClass {
		return &tg.InputPeerChannel{ChannelID: id, AccessHash: accessHash}
	},
}

func buildInputPeer(peer peerRecord) (tg.InputPeerClass, error) {
	peerType, id, err := parseChatID(peer.ChatID)
	if err != nil {
		return nil, err
	}
	return inputPeerBuilders[peerType](id, peer.AccessHash), nil
}

var newMessageExtractors = map[uint32]func(tg.UpdateClass) tg.MessageClass{
	tg.UpdateNewMessageTypeID:        func(u tg.UpdateClass) tg.MessageClass { return u.(*tg.UpdateNewMessage).Message },
	tg.UpdateNewChannelMessageTypeID: func(u tg.UpdateClass) tg.MessageClass { return u.(*tg.UpdateNewChannelMessage).Message },
}

type updatesList interface {
	GetUpdates() []tg.UpdateClass
}

// extractSent finds the id and date of the message just sent in the answer of messages.sendMessage.
// When only updateMessageID came, the date is 0 and the caller uses the local clock.
func extractSent(updates tg.UpdatesClass) (int, int, bool) {
	if short, isShort := updates.(*tg.UpdateShortSentMessage); isShort {
		return short.ID, short.Date, true
	}
	list, isList := updates.(updatesList)
	if !isList {
		return 0, 0, false
	}
	fallbackID := 0
	for _, update := range list.GetUpdates() {
		if msg := sentMessageOf(update); msg != nil {
			return msg.ID, msg.Date, true
		}
		fallbackID = max(fallbackID, messageIDOf(update))
	}
	return fallbackID, 0, fallbackID != 0
}

func sentMessageOf(update tg.UpdateClass) *tg.Message {
	extract, found := newMessageExtractors[update.TypeID()]
	if !found {
		return nil
	}
	msg, ok := extract(update).(*tg.Message)
	if !ok || !msg.Out {
		return nil
	}
	return msg
}

func messageIDOf(update tg.UpdateClass) int {
	assigned, ok := update.(*tg.UpdateMessageID)
	if !ok {
		return 0
	}
	return assigned.ID
}
