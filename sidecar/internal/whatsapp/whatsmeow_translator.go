package whatsapp

import (
	"encoding/base64"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waWeb"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// chatKindsByServer: "lid" is the anonymous id WhatsApp now uses for people; it is a direct chat like
// the phone number one. Unknown servers are treated as direct too.
var chatKindsByServer = map[string]domain.ChatKind{
	types.DefaultUserServer: domain.ChatKindDirect,
	types.HiddenUserServer:  domain.ChatKindDirect,
	types.GroupServer:       domain.ChatKindGroup,
	types.NewsletterServer:  domain.ChatKindChannel,
}

func chatKindOf(jid types.JID) domain.ChatKind {
	kind, found := chatKindsByServer[jid.Server]
	if !found {
		return domain.ChatKindDirect
	}
	return kind
}

// bodyExtractors read the text of the message itself; a caption belongs to the media.
var bodyExtractors = []func(*waE2E.Message) string{
	func(m *waE2E.Message) string { return m.GetConversation() },
	func(m *waE2E.Message) string { return m.GetExtendedTextMessage().GetText() },
}

// quoteExtractors read what a reply shows of the original: its text or the caption of its media.
var quoteExtractors = append(append([]func(*waE2E.Message) string{}, bodyExtractors...),
	func(m *waE2E.Message) string { return m.GetImageMessage().GetCaption() },
	func(m *waE2E.Message) string { return m.GetVideoMessage().GetCaption() },
	func(m *waE2E.Message) string { return m.GetDocumentMessage().GetCaption() },
)

var audioKinds = map[bool]domain.MediaKind{true: domain.MediaKindVoice, false: domain.MediaKindAudio}

var mediaReaders = []func(*waE2E.Message) *domain.Media{
	readImage, readSticker, readAudio, readVideo, readDocument,
}

func readImage(m *waE2E.Message) *domain.Media {
	image := m.GetImageMessage()
	if image == nil {
		return nil
	}
	return &domain.Media{
		Kind: domain.MediaKindImage, Mime: image.GetMimetype(), Size: int64(image.GetFileLength()),
		Width: int(image.GetWidth()), Height: int(image.GetHeight()),
		Thumbnail: encodeThumbnail(image.GetJPEGThumbnail()), Caption: image.GetCaption(),
	}
}

func readSticker(m *waE2E.Message) *domain.Media {
	sticker := m.GetStickerMessage()
	if sticker == nil {
		return nil
	}
	return &domain.Media{
		Kind: domain.MediaKindSticker, Mime: sticker.GetMimetype(), Size: int64(sticker.GetFileLength()),
		Width: int(sticker.GetWidth()), Height: int(sticker.GetHeight()),
	}
}

func readAudio(m *waE2E.Message) *domain.Media {
	audio := m.GetAudioMessage()
	if audio == nil {
		return nil
	}
	return &domain.Media{
		Kind: audioKinds[audio.GetPTT()], Mime: audio.GetMimetype(), Size: int64(audio.GetFileLength()),
		DurationSeconds: int(audio.GetSeconds()),
	}
}

func readVideo(m *waE2E.Message) *domain.Media {
	video := m.GetVideoMessage()
	if video == nil {
		return nil
	}
	return &domain.Media{
		Kind: domain.MediaKindVideo, Mime: video.GetMimetype(), Size: int64(video.GetFileLength()),
		DurationSeconds: int(video.GetSeconds()), Width: int(video.GetWidth()), Height: int(video.GetHeight()),
		Thumbnail: encodeThumbnail(video.GetJPEGThumbnail()), Caption: video.GetCaption(),
	}
}

func readDocument(m *waE2E.Message) *domain.Media {
	doc := m.GetDocumentMessage()
	if doc == nil {
		return nil
	}
	return &domain.Media{
		Kind: domain.MediaKindDocument, Mime: doc.GetMimetype(), FileName: doc.GetFileName(),
		Size: int64(doc.GetFileLength()), Thumbnail: encodeThumbnail(doc.GetJPEGThumbnail()), Caption: doc.GetCaption(),
	}
}

func encodeThumbnail(thumbnail []byte) string {
	if len(thumbnail) == 0 {
		return ""
	}
	return base64.StdEncoding.EncodeToString(thumbnail)
}

var contextExtractors = []func(*waE2E.Message) *waE2E.ContextInfo{
	func(m *waE2E.Message) *waE2E.ContextInfo { return m.GetExtendedTextMessage().GetContextInfo() },
	func(m *waE2E.Message) *waE2E.ContextInfo { return m.GetImageMessage().GetContextInfo() },
	func(m *waE2E.Message) *waE2E.ContextInfo { return m.GetVideoMessage().GetContextInfo() },
	func(m *waE2E.Message) *waE2E.ContextInfo { return m.GetAudioMessage().GetContextInfo() },
	func(m *waE2E.Message) *waE2E.ContextInfo { return m.GetDocumentMessage().GetContextInfo() },
	func(m *waE2E.Message) *waE2E.ContextInfo { return m.GetStickerMessage().GetContextInfo() },
}

// translateMessage converts a whatsmeow message into the contract type. It reports false for what
// is not a conversation message: reactions, protocol messages, status updates and broadcast lists.
// SenderName is only the push name that came with it; the client resolves the final name.
func translateMessage(evt *events.Message) (domain.Message, bool) {
	if evt.Info.Chat.Server == types.BroadcastServer {
		return domain.Message{}, false
	}
	text := firstText(evt.Message, bodyExtractors)
	media := extractMedia(evt.Message)
	if text == "" && media == nil {
		return domain.Message{}, false
	}
	return domain.Message{
		ID:         evt.Info.ID,
		ChatID:     evt.Info.Chat.ToNonAD().String(),
		SenderID:   evt.Info.Sender.ToNonAD().String(),
		SenderName: evt.Info.PushName,
		FromMe:     evt.Info.IsFromMe,
		Timestamp:  evt.Info.Timestamp.UnixMilli(),
		Text:       text,
		ReplyTo:    extractReplyTo(evt.Message),
		Media:      media,
		Status:     statusOf(evt),
		Forwarded:  isForwarded(evt.Message),
	}, true
}

// webStatuses: a history sync copy of my message says how far it got; a live one was just sent.
var webStatuses = map[waWeb.WebMessageInfo_Status]domain.MessageStatus{
	waWeb.WebMessageInfo_SERVER_ACK:   domain.StatusSent,
	waWeb.WebMessageInfo_DELIVERY_ACK: domain.StatusDelivered,
	waWeb.WebMessageInfo_READ:         domain.StatusRead,
	waWeb.WebMessageInfo_PLAYED:       domain.StatusRead,
}

func statusOf(evt *events.Message) domain.MessageStatus {
	if !evt.Info.IsFromMe {
		return ""
	}
	if status, found := webStatuses[evt.SourceWebMsg.GetStatus()]; found {
		return status
	}
	return domain.StatusSent
}

func isForwarded(msg *waE2E.Message) bool {
	for _, extract := range contextExtractors {
		if extract(msg).GetIsForwarded() {
			return true
		}
	}
	return false
}

func firstText(msg *waE2E.Message, extractors []func(*waE2E.Message) string) string {
	for _, extract := range extractors {
		if text := extract(msg); text != "" {
			return text
		}
	}
	return ""
}

func extractMedia(msg *waE2E.Message) *domain.Media {
	for _, read := range mediaReaders {
		if media := read(msg); media != nil {
			return media
		}
	}
	return nil
}

func extractReplyTo(msg *waE2E.Message) *domain.ReplyTo {
	for _, extract := range contextExtractors {
		info := extract(msg)
		if info.GetStanzaID() != "" {
			return &domain.ReplyTo{ID: info.GetStanzaID(), Text: firstText(info.GetQuotedMessage(), quoteExtractors)}
		}
	}
	return nil
}

// buildTextMessage uses the plain "conversation" field unless it must quote another message.
func buildTextMessage(text chat.OutgoingText) *waE2E.Message {
	if text.ReplyTo == nil {
		return &waE2E.Message{Conversation: proto.String(text.Text)}
	}
	return &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{
		Text:        proto.String(text.Text),
		ContextInfo: buildReplyContext(text.ReplyTo),
	}}
}

// buildReplyContext quotes the original message; nil when not replying.
func buildReplyContext(original *domain.Message) *waE2E.ContextInfo {
	if original == nil {
		return nil
	}
	return &waE2E.ContextInfo{
		StanzaID:      proto.String(original.ID),
		Participant:   proto.String(original.SenderID),
		QuotedMessage: &waE2E.Message{Conversation: proto.String(chat.QuotedText(*original))},
	}
}
