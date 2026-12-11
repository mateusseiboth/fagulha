package whatsapp

import (
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

var chatKindsByServer = map[string]domain.ChatKind{
	types.GroupServer:      domain.ChatKindGroup,
	types.NewsletterServer: domain.ChatKindChannel,
}

func chatKindOf(jid types.JID) domain.ChatKind {
	kind, found := chatKindsByServer[jid.Server]
	if !found {
		return domain.ChatKindDirect
	}
	return kind
}

// textExtractors are tried in order; the first non-empty text wins.
var textExtractors = []func(*waE2E.Message) string{
	func(m *waE2E.Message) string { return m.GetConversation() },
	func(m *waE2E.Message) string { return m.GetExtendedTextMessage().GetText() },
	func(m *waE2E.Message) string { return m.GetImageMessage().GetCaption() },
	func(m *waE2E.Message) string { return m.GetVideoMessage().GetCaption() },
	func(m *waE2E.Message) string { return m.GetDocumentMessage().GetCaption() },
}

var mediaExtractors = []func(*waE2E.Message) *domain.Media{
	func(m *waE2E.Message) *domain.Media {
		return buildMedia(m.GetImageMessage() != nil, domain.MediaKindImage, m.GetImageMessage().GetMimetype(), "")
	},
	func(m *waE2E.Message) *domain.Media {
		return buildMedia(m.GetStickerMessage() != nil, domain.MediaKindSticker, m.GetStickerMessage().GetMimetype(), "")
	},
	func(m *waE2E.Message) *domain.Media {
		return buildMedia(m.GetAudioMessage() != nil, domain.MediaKindAudio, m.GetAudioMessage().GetMimetype(), "")
	},
	func(m *waE2E.Message) *domain.Media {
		return buildMedia(m.GetVideoMessage() != nil, domain.MediaKindVideo, m.GetVideoMessage().GetMimetype(), "")
	},
	func(m *waE2E.Message) *domain.Media {
		doc := m.GetDocumentMessage()
		return buildMedia(doc != nil, domain.MediaKindDocument, doc.GetMimetype(), doc.GetFileName())
	},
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
func translateMessage(evt *events.Message) (domain.Message, bool) {
	if evt.Info.Chat.Server == types.BroadcastServer {
		return domain.Message{}, false
	}
	text := extractText(evt.Message)
	media := extractMedia(evt.Message)
	if text == "" && media == nil {
		return domain.Message{}, false
	}
	return domain.Message{
		ID:         evt.Info.ID,
		ChatID:     evt.Info.Chat.ToNonAD().String(),
		SenderID:   evt.Info.Sender.ToNonAD().String(),
		SenderName: buildSenderName(evt.Info),
		FromMe:     evt.Info.IsFromMe,
		Timestamp:  evt.Info.Timestamp.UnixMilli(),
		Text:       text,
		ReplyTo:    extractReplyTo(evt.Message),
		Media:      media,
	}, true
}

func buildSenderName(info types.MessageInfo) string {
	if info.PushName != "" {
		return info.PushName
	}
	return info.Sender.User
}

func extractText(msg *waE2E.Message) string {
	for _, extract := range textExtractors {
		if text := extract(msg); text != "" {
			return text
		}
	}
	return ""
}

func extractMedia(msg *waE2E.Message) *domain.Media {
	for _, extract := range mediaExtractors {
		if media := extract(msg); media != nil {
			return media
		}
	}
	return nil
}

func buildMedia(present bool, kind domain.MediaKind, mime, fileName string) *domain.Media {
	if !present {
		return nil
	}
	return &domain.Media{Kind: kind, Mime: mime, FileName: fileName}
}

func extractReplyTo(msg *waE2E.Message) *domain.ReplyTo {
	for _, extract := range contextExtractors {
		info := extract(msg)
		if info.GetStanzaID() != "" {
			return &domain.ReplyTo{ID: info.GetStanzaID(), Text: extractText(info.GetQuotedMessage())}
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
		Text: proto.String(text.Text),
		ContextInfo: &waE2E.ContextInfo{
			StanzaID:      proto.String(text.ReplyTo.ID),
			Participant:   proto.String(text.ReplyTo.SenderID),
			QuotedMessage: &waE2E.Message{Conversation: proto.String(text.ReplyTo.Text)},
		},
	}}
}
