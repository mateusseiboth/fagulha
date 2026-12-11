package telegram

import (
	"encoding/json"
	"testing"

	"github.com/gotd/td/tg"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

var (
	self     = &domain.Account{ID: "user:1", Name: "Eu"}
	ana      = &tg.User{ID: 5, AccessHash: 55, FirstName: "Ana", LastName: "Souza"}
	family   = &tg.Chat{ID: 3, Title: "Família"}
	devs     = &tg.Channel{ID: 9, AccessHash: 99, Title: "Devs", Megagroup: true}
	news     = &tg.Channel{ID: 10, AccessHash: 100, Title: "Notícias"}
	entities = tg.Entities{
		Users:    map[int64]*tg.User{5: ana, 7: {ID: 7, FirstName: "Bia"}},
		Chats:    map[int64]*tg.Chat{3: family},
		Channels: map[int64]*tg.Channel{9: devs, 10: news},
	}
)

func TestPeerKeyOf(t *testing.T) {
	cases := map[string]tg.PeerClass{
		"user:5":    &tg.PeerUser{UserID: 5},
		"chat:3":    &tg.PeerChat{ChatID: 3},
		"channel:9": &tg.PeerChannel{ChannelID: 9},
	}
	for want, peer := range cases {
		if got := peerKeyOf(peer); got != want {
			t.Fatalf("esperava %s, veio %s", want, got)
		}
	}
}

func TestParseChatID(t *testing.T) {
	kind, id, err := parseChatID("channel:9")
	if err != nil || kind != "channel" || id != 9 {
		t.Fatalf("parse inesperado: %s %d %v", kind, id, err)
	}
	for _, invalid := range []string{"", "user", "user:x", "grupo:1"} {
		if _, _, err := parseChatID(invalid); err == nil {
			t.Fatalf("%q deveria ser inválido", invalid)
		}
	}
}

func TestChatInfoOf(t *testing.T) {
	cases := map[string]history.ChatInfo{
		"user:5":     {ID: "user:5", Title: "Ana Souza", Kind: domain.ChatKindDirect},
		"chat:3":     {ID: "chat:3", Title: "Família", Kind: domain.ChatKindGroup},
		"channel:9":  {ID: "channel:9", Title: "Devs", Kind: domain.ChatKindGroup},
		"channel:10": {ID: "channel:10", Title: "Notícias", Kind: domain.ChatKindChannel},
		"user:404":   {ID: "user:404", Kind: domain.ChatKindDirect},
	}
	for key, want := range cases {
		if got := chatInfoOf(key, entities); got != want {
			t.Fatalf("%s: esperava %+v, veio %+v", key, want, got)
		}
	}
}

func TestTranslateIncomingPrivateMessage(t *testing.T) {
	msg := &tg.Message{ID: 20, PeerID: &tg.PeerUser{UserID: 5}, Date: 1_700_000_000, Message: "oi"}

	got, ok := translateMessage(msg, entities, self)

	want := domain.Message{ID: "20", ChatID: "user:5", SenderID: "user:5", SenderName: "Ana Souza", Timestamp: 1_700_000_000_000, Text: "oi"}
	if !ok {
		t.Fatal("mensagem de texto precisa ser aceita")
	}
	assertMessage(t, got, want)
}

func TestTranslateOutgoingMessageUsesSelf(t *testing.T) {
	msg := &tg.Message{ID: 21, Out: true, PeerID: &tg.PeerUser{UserID: 5}, Date: 10, Message: "tchau"}

	got, _ := translateMessage(msg, entities, self)

	if !got.FromMe || got.SenderID != "user:1" || got.SenderName != "Eu" || got.ChatID != "user:5" {
		t.Fatalf("mensagem enviada inesperada: %+v", got)
	}
}

func TestTranslateGroupMessageWithReply(t *testing.T) {
	msg := &tg.Message{ID: 30, PeerID: &tg.PeerChat{ChatID: 3}, Date: 10, Message: "sim"}
	msg.SetFromID(&tg.PeerUser{UserID: 7})
	reply := &tg.MessageReplyHeader{}
	reply.SetReplyToMsgID(29)
	msg.SetReplyTo(reply)

	got, _ := translateMessage(msg, entities, self)

	if got.ChatID != "chat:3" || got.SenderID != "user:7" || got.SenderName != "Bia" || got.ReplyTo == nil || got.ReplyTo.ID != "29" {
		t.Fatalf("mensagem de grupo inesperada: %+v", got)
	}
}

func TestTranslateChannelPostUsesChannelAsSender(t *testing.T) {
	msg := &tg.Message{ID: 40, Post: true, PeerID: &tg.PeerChannel{ChannelID: 10}, Date: 10, Message: "novidade"}

	got, _ := translateMessage(msg, entities, self)

	if got.SenderID != "channel:10" || got.SenderName != "Notícias" {
		t.Fatalf("post inesperado: %+v", got)
	}
}

func TestTranslateMedia(t *testing.T) {
	document := func(mime string, attrs ...tg.DocumentAttributeClass) tg.MessageMediaClass {
		media := &tg.MessageMediaDocument{}
		media.SetDocument(&tg.Document{MimeType: mime, Attributes: attrs})
		return media
	}
	cases := map[string]struct {
		media tg.MessageMediaClass
		want  domain.Media
	}{
		"foto":      {&tg.MessageMediaPhoto{}, domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg"}},
		"figurinha": {document("image/webp", &tg.DocumentAttributeSticker{}), domain.Media{Kind: domain.MediaKindSticker, Mime: "image/webp"}},
		"áudio":     {document("audio/ogg", &tg.DocumentAttributeAudio{Voice: true}), domain.Media{Kind: domain.MediaKindAudio, Mime: "audio/ogg"}},
		"vídeo":     {document("video/mp4", &tg.DocumentAttributeVideo{}, &tg.DocumentAttributeFilename{FileName: "v.mp4"}), domain.Media{Kind: domain.MediaKindVideo, Mime: "video/mp4", FileName: "v.mp4"}},
		"documento": {document("application/pdf", &tg.DocumentAttributeFilename{FileName: "nota.pdf"}), domain.Media{Kind: domain.MediaKindDocument, Mime: "application/pdf", FileName: "nota.pdf"}},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			msg := &tg.Message{ID: 50, PeerID: &tg.PeerUser{UserID: 5}, Date: 10}
			msg.SetMedia(tc.media)

			got, ok := translateMessage(msg, entities, self)

			if !ok || got.Media == nil || *got.Media != tc.want {
				t.Fatalf("mídia inesperada: %+v", got.Media)
			}
		})
	}
}

func TestTranslateSkipsEmptyAndServiceMessages(t *testing.T) {
	empty := &tg.Message{ID: 60, PeerID: &tg.PeerUser{UserID: 5}, Date: 10}
	geo := &tg.Message{ID: 61, PeerID: &tg.PeerUser{UserID: 5}, Date: 10}
	geo.SetMedia(&tg.MessageMediaGeo{})

	if _, ok := translateMessage(empty, entities, self); ok {
		t.Fatal("mensagem vazia não entra")
	}
	if _, ok := translateMessage(geo, entities, self); ok {
		t.Fatal("localização sem texto não entra nesta versão")
	}
	if _, ok := translateMessageClass(&tg.MessageService{ID: 62}, entities, self); ok {
		t.Fatal("mensagem de serviço não entra")
	}
}

func TestTranslateDialogs(t *testing.T) {
	last := &tg.Message{ID: 70, PeerID: &tg.PeerUser{UserID: 5}, Date: 10, Message: "até"}
	dialogs := []tg.DialogClass{
		&tg.Dialog{Peer: &tg.PeerUser{UserID: 5}, TopMessage: 70, UnreadCount: 2},
		&tg.Dialog{Peer: &tg.PeerChannel{ChannelID: 10}, TopMessage: 99, UnreadCount: 0},
	}

	got := translateDialogs(dialogs, []tg.MessageClass{last}, entities, self)

	if len(got) != 2 || got[0].Chat.Title != "Ana Souza" || got[0].Unread != 2 || got[0].LastMessage.ID != "70" {
		t.Fatalf("diálogos inesperados: %+v", got)
	}
	if got[1].Chat.Kind != domain.ChatKindChannel || got[1].LastMessage != nil {
		t.Fatalf("canal inesperado: %+v", got[1])
	}
}

func TestPeerRecordsOf(t *testing.T) {
	got := peerRecordsOf(entities)

	want := map[string]peerRecord{
		"user:5":     {ChatID: "user:5", Kind: domain.ChatKindDirect, AccessHash: 55},
		"user:7":     {ChatID: "user:7", Kind: domain.ChatKindDirect},
		"chat:3":     {ChatID: "chat:3", Kind: domain.ChatKindGroup},
		"channel:9":  {ChatID: "channel:9", Kind: domain.ChatKindGroup, AccessHash: 99},
		"channel:10": {ChatID: "channel:10", Kind: domain.ChatKindChannel, AccessHash: 100},
	}
	if len(got) != len(want) {
		t.Fatalf("esperava %d peers, veio %+v", len(want), got)
	}
	for _, peer := range got {
		if want[peer.ChatID] != peer {
			t.Fatalf("peer inesperado: %+v", peer)
		}
	}
}

func TestBuildInputPeer(t *testing.T) {
	user, _ := buildInputPeer(peerRecord{ChatID: "user:5", AccessHash: 55})
	group, _ := buildInputPeer(peerRecord{ChatID: "chat:3"})
	channel, _ := buildInputPeer(peerRecord{ChatID: "channel:9", AccessHash: 99})

	if u, ok := user.(*tg.InputPeerUser); !ok || u.UserID != 5 || u.AccessHash != 55 {
		t.Fatalf("usuário inesperado: %+v", user)
	}
	if g, ok := group.(*tg.InputPeerChat); !ok || g.ChatID != 3 {
		t.Fatalf("grupo inesperado: %+v", group)
	}
	if c, ok := channel.(*tg.InputPeerChannel); !ok || c.ChannelID != 9 || c.AccessHash != 99 {
		t.Fatalf("canal inesperado: %+v", channel)
	}
}

func TestExtractSentFromShortUpdate(t *testing.T) {
	id, date, ok := extractSent(&tg.UpdateShortSentMessage{ID: 80, Date: 1000})

	if !ok || id != 80 || date != 1000 {
		t.Fatalf("envio inesperado: %d %d %v", id, date, ok)
	}
}

func TestExtractSentFromFullUpdates(t *testing.T) {
	updates := &tg.Updates{Updates: []tg.UpdateClass{
		&tg.UpdateMessageID{ID: 81, RandomID: 1},
		&tg.UpdateNewMessage{Message: &tg.Message{ID: 81, Out: true, Date: 2000, PeerID: &tg.PeerUser{UserID: 5}}},
	}}

	id, date, ok := extractSent(updates)

	if !ok || id != 81 || date != 2000 {
		t.Fatalf("envio inesperado: %d %d %v", id, date, ok)
	}
}

func TestExtractSentFromChannelUpdates(t *testing.T) {
	updates := &tg.Updates{Updates: []tg.UpdateClass{
		&tg.UpdateNewChannelMessage{Message: &tg.Message{ID: 82, Out: true, Date: 3000, PeerID: &tg.PeerChannel{ChannelID: 9}}},
	}}

	id, date, ok := extractSent(updates)

	if !ok || id != 82 || date != 3000 {
		t.Fatalf("envio inesperado: %d %d %v", id, date, ok)
	}
}

func assertMessage(t *testing.T, got, want domain.Message) {
	t.Helper()
	gotJSON, _ := json.Marshal(got)
	wantJSON, _ := json.Marshal(want)
	if string(gotJSON) != string(wantJSON) {
		t.Fatalf("mensagem diferente\n got: %s\nwant: %s", gotJSON, wantJSON)
	}
}
