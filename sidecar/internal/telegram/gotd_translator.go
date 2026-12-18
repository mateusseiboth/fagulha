package telegram

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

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
		return withFallbackTitle(history.ChatInfo{ID: key, Title: buildUserName(e.Users[id]), Kind: domain.ChatKindDirect}, id)
	},
	peerTypeChat: func(key string, id int64, e tg.Entities) history.ChatInfo {
		return withFallbackTitle(history.ChatInfo{ID: key, Title: e.Chats[id].GetTitle(), Kind: domain.ChatKindGroup}, id)
	},
	peerTypeChannel: func(key string, id int64, e tg.Entities) history.ChatInfo {
		channel := e.Channels[id]
		return withFallbackTitle(history.ChatInfo{ID: key, Title: channel.GetTitle(), Kind: channelKindOf(channel)}, id)
	},
}

// fallbackTitles name a chat whose entity did not come or has no name (deleted account). They are
// flagged, so the history keeps any real name it already has.
var fallbackTitles = map[domain.ChatKind]func(id int64) string{
	domain.ChatKindDirect:  func(id int64) string { return "Usuário " + strconv.FormatInt(id, 10) },
	domain.ChatKindGroup:   func(int64) string { return "Grupo" },
	domain.ChatKindChannel: func(int64) string { return "Canal" },
}

func withFallbackTitle(info history.ChatInfo, id int64) history.ChatInfo {
	if info.Title != "" {
		return info
	}
	info.Title = fallbackTitles[info.Kind](id)
	info.IsFallbackTitle = true
	return info
}

// chatInfoOf describes a chat from the entities that came with an update or a list. The title is
// never empty: an unknown peer gets a fallback that does not replace the name in the history.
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
	translated := domain.Message{
		ID:         strconv.Itoa(msg.ID),
		ChatID:     peerKeyOf(msg.PeerID),
		SenderID:   senderID,
		SenderName: senderName,
		FromMe:     msg.Out,
		Timestamp:  int64(msg.Date) * 1000,
		Text:       msg.Message,
		ReplyTo:    extractReplyTo(msg),
		Media:      media,
		Status:     outgoingStatus[msg.Out],
		Reactions:  extractReactions(msg, e, self),
		Edited:     isEdited(msg),
		Forwarded:  isForwardedMessage(msg),
	}
	return moveCaption(translated), true
}

// outgoingStatus: Telegram has no delivery receipt; my message is sent until the read outbox says read.
var outgoingStatus = map[bool]domain.MessageStatus{true: domain.StatusSent, false: ""}

// isEdited: a hidden edit (reactions, a link preview) is not an edit the user made.
func isEdited(msg *tg.Message) bool {
	_, edited := msg.GetEditDate()
	return edited && !msg.EditHide
}

func isForwardedMessage(msg *tg.Message) bool {
	_, forwarded := msg.GetFwdFrom()
	return forwarded
}

func extractReactions(msg *tg.Message, e tg.Entities, self *domain.Account) []domain.Reaction {
	reactions, found := msg.GetReactions()
	if !found {
		return nil
	}
	return translateReactions(reactions, e, self)
}

// maxUnnamedReactions bounds the reactions whose author Telegram does not list (large groups and
// channels count thousands).
const maxUnnamedReactions = 50

var reactionEmojis = map[uint32]func(tg.ReactionClass) string{
	tg.ReactionEmojiTypeID: func(r tg.ReactionClass) string { return r.(*tg.ReactionEmoji).Emoticon },
	tg.ReactionPaidTypeID:  func(tg.ReactionClass) string { return "⭐" },
}

// emojiOf is empty for custom emoji reactions, which need a premium document to show.
func emojiOf(reaction tg.ReactionClass) string {
	if reaction == nil {
		return ""
	}
	read, known := reactionEmojis[reaction.TypeID()]
	if !known {
		return ""
	}
	return read(reaction)
}

// translateReactions names who reacted from the recent list and completes each emoji up to its count
// with unnamed entries (mine first, when I chose it and it was not listed).
func translateReactions(reactions tg.MessageReactions, e tg.Entities, self *domain.Account) []domain.Reaction {
	result := []domain.Reaction{}
	listed := map[string]int{}
	mineListed := false
	for _, recent := range reactions.RecentReactions {
		reaction, ok := translatePeerReaction(recent, e, self)
		if !ok {
			continue
		}
		listed[reaction.Emoji]++
		mineListed = mineListed || reaction.FromMe
		result = append(result, reaction)
	}
	for _, count := range reactions.Results {
		result = append(result, buildUnlisted(count, listed, !mineListed, self)...)
	}
	if len(result) == 0 {
		return nil
	}
	return result
}

func translatePeerReaction(recent tg.MessagePeerReaction, e tg.Entities, self *domain.Account) (domain.Reaction, bool) {
	emoji := emojiOf(recent.Reaction)
	if emoji == "" {
		return domain.Reaction{}, false
	}
	key := peerKeyOf(recent.PeerID)
	if recent.My || (self != nil && key == self.ID) {
		return buildOwnReaction(emoji, self), true
	}
	return domain.Reaction{Emoji: emoji, SenderID: key, SenderName: chatInfoOf(key, e).Title}, true
}

func buildOwnReaction(emoji string, self *domain.Account) domain.Reaction {
	reaction := domain.Reaction{Emoji: emoji, FromMe: true}
	if self != nil {
		reaction.SenderID, reaction.SenderName = self.ID, self.Name
	}
	return reaction
}

func buildUnlisted(count tg.ReactionCount, listed map[string]int, mineMissing bool, self *domain.Account) []domain.Reaction {
	emoji := emojiOf(count.Reaction)
	remaining := count.Count - listed[emoji]
	if emoji == "" || remaining <= 0 {
		return nil
	}
	result := []domain.Reaction{}
	if _, chosen := count.GetChosenOrder(); chosen && mineMissing {
		result = append(result, buildOwnReaction(emoji, self))
		remaining--
	}
	for range min(remaining, maxUnnamedReactions) {
		result = append(result, domain.Reaction{Emoji: emoji})
	}
	return result
}

// moveCaption: on Telegram the text of a media message is its caption, which belongs to the media.
func moveCaption(msg domain.Message) domain.Message {
	if msg.Media == nil {
		return msg
	}
	msg.Media.Caption = msg.Text
	msg.Text = ""
	return msg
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
	tg.MessageMediaPhotoTypeID:    buildPhotoMedia,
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

// buildPhotoMedia describes the photo by its largest size, the one media.download fetches.
func buildPhotoMedia(media tg.MessageMediaClass) *domain.Media {
	result := &domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg"}
	photo, found := photoOf(media)
	if !found {
		return result
	}
	if size, hasSize := largestPhotoSize(photo.Sizes); hasSize {
		result.Width, result.Height, result.Size = size.width, size.height, int64(size.bytes)
	}
	return result
}

func photoOf(media tg.MessageMediaClass) (*tg.Photo, bool) {
	photoClass, hasPhoto := media.(*tg.MessageMediaPhoto).GetPhoto()
	if !hasPhoto {
		return nil, false
	}
	photo, ok := photoClass.(*tg.Photo)
	return photo, ok
}

type photoSize struct {
	kind          string
	width, height int
	bytes         int
}

// photoSizeReaders: stripped and cached sizes are inline previews, not downloadable files.
var photoSizeReaders = map[uint32]func(tg.PhotoSizeClass) photoSize{
	tg.PhotoSizeTypeID: func(s tg.PhotoSizeClass) photoSize {
		size := s.(*tg.PhotoSize)
		return photoSize{kind: size.Type, width: size.W, height: size.H, bytes: size.Size}
	},
	tg.PhotoSizeProgressiveTypeID: func(s tg.PhotoSizeClass) photoSize {
		size := s.(*tg.PhotoSizeProgressive)
		return photoSize{kind: size.Type, width: size.W, height: size.H, bytes: maxOf(size.Sizes)}
	},
}

func largestPhotoSize(sizes []tg.PhotoSizeClass) (photoSize, bool) {
	var largest photoSize
	for _, sizeClass := range sizes {
		read, downloadable := photoSizeReaders[sizeClass.TypeID()]
		if !downloadable {
			continue
		}
		if size := read(sizeClass); size.width*size.height > largest.width*largest.height {
			largest = size
		}
	}
	return largest, largest.kind != ""
}

func maxOf(values []int) int {
	largest := 0
	for _, value := range values {
		largest = max(largest, value)
	}
	return largest
}

func documentOf(media tg.MessageMediaClass) (*tg.Document, bool) {
	documentClass, hasDocument := media.(*tg.MessageMediaDocument).GetDocument()
	if !hasDocument {
		return nil, false
	}
	document, ok := documentClass.(*tg.Document)
	return document, ok
}

func buildDocumentMedia(media tg.MessageMediaClass) *domain.Media {
	document, found := documentOf(media)
	if !found {
		return nil
	}
	result := &domain.Media{Kind: documentKindOf(document.Attributes), Mime: document.MimeType, Size: document.Size}
	for _, attribute := range document.Attributes {
		if read, known := attributeReaders[attribute.TypeID()]; known {
			read(attribute, result)
		}
	}
	return result
}

// attributeReaders copy the metadata each document attribute carries.
var attributeReaders = map[uint32]func(tg.DocumentAttributeClass, *domain.Media){
	tg.DocumentAttributeFilenameTypeID: func(a tg.DocumentAttributeClass, m *domain.Media) {
		m.FileName = a.(*tg.DocumentAttributeFilename).FileName
	},
	tg.DocumentAttributeAudioTypeID: func(a tg.DocumentAttributeClass, m *domain.Media) {
		m.DurationSeconds = a.(*tg.DocumentAttributeAudio).Duration
	},
	tg.DocumentAttributeVideoTypeID: func(a tg.DocumentAttributeClass, m *domain.Media) {
		video := a.(*tg.DocumentAttributeVideo)
		m.DurationSeconds, m.Width, m.Height = int(math.Round(video.Duration)), video.W, video.H
	},
	tg.DocumentAttributeImageSizeTypeID: func(a tg.DocumentAttributeClass, m *domain.Media) {
		size := a.(*tg.DocumentAttributeImageSize)
		m.Width, m.Height = size.W, size.H
	},
}

var audioKinds = map[bool]domain.MediaKind{true: domain.MediaKindVoice, false: domain.MediaKindAudio}

// documentKindPriority: a sticker also has image attributes and a voice note may carry video ones, so
// the most specific kind wins.
var documentKindPriority = []struct {
	typeID uint32
	kind   func(tg.DocumentAttributeClass) domain.MediaKind
}{
	{tg.DocumentAttributeStickerTypeID, func(tg.DocumentAttributeClass) domain.MediaKind { return domain.MediaKindSticker }},
	{tg.DocumentAttributeAudioTypeID, func(a tg.DocumentAttributeClass) domain.MediaKind {
		return audioKinds[a.(*tg.DocumentAttributeAudio).Voice]
	}},
	{tg.DocumentAttributeVideoTypeID, func(tg.DocumentAttributeClass) domain.MediaKind { return domain.MediaKindVideo }},
}

func documentKindOf(attributes []tg.DocumentAttributeClass) domain.MediaKind {
	present := make(map[uint32]tg.DocumentAttributeClass, len(attributes))
	for _, attribute := range attributes {
		present[attribute.TypeID()] = attribute
	}
	for _, candidate := range documentKindPriority {
		if attribute, found := present[candidate.typeID]; found {
			return candidate.kind(attribute)
		}
	}
	return domain.MediaKindDocument
}

// archiveFolderID is the folder of archived chats on Telegram; mainFolderID is the main chat list.
const (
	mainFolderID    = 0
	archiveFolderID = 1
)

// foreverMuteAfter: Telegram mutes "forever" with a date decades ahead (usually 2^31-1).
const foreverMuteAfter = 10 * 365 * 24 * time.Hour

// buildMutedUntil reads notify_settings.mute_until (seconds): 0 when not muted or already past,
// history.MutedForever for the far future, epoch ms otherwise.
func buildMutedUntil(settings tg.PeerNotifySettings, now time.Time) int64 {
	until, set := settings.GetMuteUntil()
	at := time.Unix(int64(until), 0)
	if !set || !at.After(now) {
		return 0
	}
	if at.Sub(now) > foreverMuteAfter {
		return history.MutedForever
	}
	return at.UnixMilli()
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
			Chat:            chatInfoOf(key, e),
			Unread:          dialog.UnreadCount,
			LastMessage:     lastMessages[key+"/"+strconv.Itoa(dialog.TopMessage)],
			ReadOutboxMaxID: dialog.ReadOutboxMaxID,
			MutedUntil:      buildMutedUntil(dialog.NotifySettings, time.Now()),
			Archived:        dialog.FolderID == archiveFolderID,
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

// peerRecordsOf collects the access hashes needed to talk to these peers later, and the id of their
// current photo.
func peerRecordsOf(e tg.Entities) []peerRecord {
	records := make([]peerRecord, 0, len(e.Users)+len(e.Chats)+len(e.Channels))
	for id, user := range e.Users {
		records = append(records, peerRecord{
			ChatID: buildChatID(peerTypeUser, id), Kind: domain.ChatKindDirect, AccessHash: user.AccessHash, PhotoID: userPhotoID(user),
		})
	}
	for id, group := range e.Chats {
		records = append(records, peerRecord{ChatID: buildChatID(peerTypeChat, id), Kind: domain.ChatKindGroup, PhotoID: chatPhotoID(group.Photo)})
	}
	for id, channel := range e.Channels {
		records = append(records, peerRecord{
			ChatID: buildChatID(peerTypeChannel, id), Kind: channelKindOf(channel), AccessHash: channel.AccessHash, PhotoID: chatPhotoID(channel.Photo),
		})
	}
	return records
}

// userPhotoID reads the field itself: GetPhoto also checks the flag bit, which only decoded updates set.
func userPhotoID(user *tg.User) int64 {
	photo, ok := user.Photo.(*tg.UserProfilePhoto)
	if !ok {
		return 0
	}
	return photo.PhotoID
}

func chatPhotoID(photoClass tg.ChatPhotoClass) int64 {
	photo, ok := photoClass.(*tg.ChatPhoto)
	if !ok {
		return 0
	}
	return photo.PhotoID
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
