package whatsapp

import (
	"testing"
	"time"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

var (
	anaJID   = types.NewJID("5511888888888", types.DefaultUserServer)
	groupJID = types.NewJID("120363000000000000", types.GroupServer)
	sentAt   = time.UnixMilli(1_700_000_000_123)
)

func buildEvent(chat, sender types.JID, msg *waE2E.Message) *events.Message {
	return &events.Message{
		Info: types.MessageInfo{
			MessageSource: types.MessageSource{Chat: chat, Sender: sender, IsGroup: chat.Server == types.GroupServer},
			ID:            "ABC123",
			PushName:      "Ana",
			Timestamp:     sentAt,
		},
		Message: msg,
	}
}

func TestTranslateConversationText(t *testing.T) {
	evt := buildEvent(anaJID, anaJID, &waE2E.Message{Conversation: proto.String("oi")})

	got, ok := translateMessage(evt)

	want := domain.Message{
		ID: "ABC123", ChatID: anaJID.String(), SenderID: anaJID.String(), SenderName: "Ana",
		Timestamp: sentAt.UnixMilli(), Text: "oi",
	}
	if !ok {
		t.Fatal("mensagem de texto precisa ser aceita")
	}
	assertMessage(t, got, want)
}

func TestTranslateStripsDeviceFromJIDs(t *testing.T) {
	device := anaJID
	device.Device = 3
	evt := buildEvent(anaJID, device, &waE2E.Message{Conversation: proto.String("oi")})

	got, _ := translateMessage(evt)

	if got.SenderID != anaJID.String() {
		t.Fatalf("sender com aparelho: %s", got.SenderID)
	}
}

func TestTranslateExtendedTextWithReply(t *testing.T) {
	evt := buildEvent(groupJID, anaJID, &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{
		Text: proto.String("concordo"),
		ContextInfo: &waE2E.ContextInfo{
			StanzaID:      proto.String("Q1"),
			QuotedMessage: &waE2E.Message{Conversation: proto.String("vamos?")},
		},
	}})

	got, _ := translateMessage(evt)

	if got.Text != "concordo" || got.ReplyTo == nil || *got.ReplyTo != (domain.ReplyTo{ID: "Q1", Text: "vamos?"}) {
		t.Fatalf("resposta inesperada: %+v", got)
	}
}

func TestTranslateMediaKinds(t *testing.T) {
	cases := map[string]struct {
		msg  *waE2E.Message
		want domain.Media
		text string
	}{
		"imagem": {
			msg:  &waE2E.Message{ImageMessage: &waE2E.ImageMessage{Mimetype: proto.String("image/jpeg"), Caption: proto.String("foto")}},
			want: domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg"},
			text: "foto",
		},
		"figurinha": {
			msg:  &waE2E.Message{StickerMessage: &waE2E.StickerMessage{Mimetype: proto.String("image/webp")}},
			want: domain.Media{Kind: domain.MediaKindSticker, Mime: "image/webp"},
		},
		"áudio": {
			msg:  &waE2E.Message{AudioMessage: &waE2E.AudioMessage{Mimetype: proto.String("audio/ogg; codecs=opus")}},
			want: domain.Media{Kind: domain.MediaKindAudio, Mime: "audio/ogg; codecs=opus"},
		},
		"vídeo": {
			msg:  &waE2E.Message{VideoMessage: &waE2E.VideoMessage{Mimetype: proto.String("video/mp4")}},
			want: domain.Media{Kind: domain.MediaKindVideo, Mime: "video/mp4"},
		},
		"documento": {
			msg: &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{
				Mimetype: proto.String("application/pdf"), FileName: proto.String("nota.pdf"),
			}},
			want: domain.Media{Kind: domain.MediaKindDocument, Mime: "application/pdf", FileName: "nota.pdf"},
		},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			got, ok := translateMessage(buildEvent(anaJID, anaJID, tc.msg))

			if !ok || got.Media == nil || *got.Media != tc.want || got.Text != tc.text {
				t.Fatalf("mídia inesperada: %+v", got)
			}
		})
	}
}

func TestTranslateIgnoresMessagesWithoutContent(t *testing.T) {
	reaction := &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Text: proto.String("👍")}}

	_, ok := translateMessage(buildEvent(anaJID, anaJID, reaction))

	if ok {
		t.Fatal("reação não é mensagem de conversa")
	}
}

func TestTranslateIgnoresStatusBroadcast(t *testing.T) {
	_, ok := translateMessage(buildEvent(types.StatusBroadcastJID, anaJID, &waE2E.Message{Conversation: proto.String("status")}))

	if ok {
		t.Fatal("status não entra na lista de conversas")
	}
}

func TestTranslateUsesPhoneWhenPushNameIsMissing(t *testing.T) {
	evt := buildEvent(anaJID, anaJID, &waE2E.Message{Conversation: proto.String("oi")})
	evt.Info.PushName = ""

	got, _ := translateMessage(evt)

	if got.SenderName != "5511888888888" {
		t.Fatalf("nome inesperado: %s", got.SenderName)
	}
}

func TestChatKindOf(t *testing.T) {
	cases := map[types.JID]domain.ChatKind{
		anaJID:   domain.ChatKindDirect,
		groupJID: domain.ChatKindGroup,
		types.NewJID("123", types.NewsletterServer): domain.ChatKindChannel,
		types.NewJID("123", types.HiddenUserServer): domain.ChatKindDirect,
	}
	for jid, want := range cases {
		if got := chatKindOf(jid); got != want {
			t.Fatalf("%s: esperava %s, veio %s", jid, want, got)
		}
	}
}

func TestBuildTextMessagePlain(t *testing.T) {
	got := buildTextMessage(chat.OutgoingText{Text: "oi"})

	if got.GetConversation() != "oi" || got.GetExtendedTextMessage() != nil {
		t.Fatalf("mensagem inesperada: %v", got)
	}
}

func TestBuildTextMessageWithReplyQuotesOriginal(t *testing.T) {
	original := &domain.Message{ID: "Q1", SenderID: anaJID.String(), Text: "vamos?"}

	got := buildTextMessage(chat.OutgoingText{Text: "sim", ReplyTo: original})

	ext := got.GetExtendedTextMessage()
	info := ext.GetContextInfo()
	if ext.GetText() != "sim" || info.GetStanzaID() != "Q1" || info.GetParticipant() != anaJID.String() ||
		info.GetQuotedMessage().GetConversation() != "vamos?" {
		t.Fatalf("resposta montada errada: %v", got)
	}
}
