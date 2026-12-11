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
	ana      = &tg.User{ID: 5, AccessHash: 55, FirstName: "Ana", LastName: "Souza", Photo: &tg.UserProfilePhoto{PhotoID: 500}}
	family   = &tg.Chat{ID: 3, Title: "Família", Photo: &tg.ChatPhoto{PhotoID: 300}}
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
		"user:404":   {ID: "user:404", Title: "Usuário 404", Kind: domain.ChatKindDirect, IsFallbackTitle: true},
		"chat:404":   {ID: "chat:404", Title: "Grupo", Kind: domain.ChatKindGroup, IsFallbackTitle: true},
		"channel:44": {ID: "channel:44", Title: "Canal", Kind: domain.ChatKindChannel, IsFallbackTitle: true},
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
		media.SetDocument(&tg.Document{MimeType: mime, Size: 4096, Attributes: attrs})
		return media
	}
	photo := &tg.MessageMediaPhoto{}
	photo.SetPhoto(&tg.Photo{Sizes: []tg.PhotoSizeClass{
		&tg.PhotoStrippedSize{Type: "i"},
		&tg.PhotoSize{Type: "m", W: 320, H: 240, Size: 9000},
		&tg.PhotoSizeProgressive{Type: "y", W: 1280, H: 960, Sizes: []int{1000, 50000, 90000}},
	}})
	cases := map[string]struct {
		media tg.MessageMediaClass
		want  domain.Media
	}{
		"foto": {photo, domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg", Width: 1280, Height: 960, Size: 90000, Caption: "legenda"}},
		"figurinha": {document("image/webp", &tg.DocumentAttributeSticker{}, &tg.DocumentAttributeImageSize{W: 512, H: 512}),
			domain.Media{Kind: domain.MediaKindSticker, Mime: "image/webp", Size: 4096, Width: 512, Height: 512, Caption: "legenda"}},
		"voz": {document("audio/ogg", &tg.DocumentAttributeAudio{Voice: true, Duration: 7}),
			domain.Media{Kind: domain.MediaKindVoice, Mime: "audio/ogg", Size: 4096, DurationSeconds: 7, Caption: "legenda"}},
		"áudio": {document("audio/mpeg", &tg.DocumentAttributeAudio{Duration: 180}, &tg.DocumentAttributeFilename{FileName: "m.mp3"}),
			domain.Media{Kind: domain.MediaKindAudio, Mime: "audio/mpeg", FileName: "m.mp3", Size: 4096, DurationSeconds: 180, Caption: "legenda"}},
		"vídeo": {document("video/mp4", &tg.DocumentAttributeVideo{Duration: 12.6, W: 640, H: 360}, &tg.DocumentAttributeFilename{FileName: "v.mp4"}),
			domain.Media{Kind: domain.MediaKindVideo, Mime: "video/mp4", FileName: "v.mp4", Size: 4096, DurationSeconds: 13, Width: 640, Height: 360, Caption: "legenda"}},
		"documento": {document("application/pdf", &tg.DocumentAttributeFilename{FileName: "nota.pdf"}),
			domain.Media{Kind: domain.MediaKindDocument, Mime: "application/pdf", FileName: "nota.pdf", Size: 4096, Caption: "legenda"}},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			msg := &tg.Message{ID: 50, PeerID: &tg.PeerUser{UserID: 5}, Date: 10, Message: "legenda"}
			msg.SetMedia(tc.media)

			got, ok := translateMessage(msg, entities, self)

			if !ok || got.Media == nil || *got.Media != tc.want || got.Text != "" {
				t.Fatalf("mídia inesperada: %+v (texto %q)", got.Media, got.Text)
			}
		})
	}
}

func TestSenderWithoutEntityStillHasName(t *testing.T) {
	msg := &tg.Message{ID: 51, PeerID: &tg.PeerChat{ChatID: 3}, Date: 10, Message: "oi"}
	msg.SetFromID(&tg.PeerUser{UserID: 404})

	got, _ := translateMessage(msg, entities, self)

	if got.SenderName != "Usuário 404" {
		t.Fatalf("remetente sem dados precisa de nome: %q", got.SenderName)
	}
}

func TestUserWithoutAnyNameGetsFallback(t *testing.T) {
	deleted := tg.Entities{Users: map[int64]*tg.User{8: {ID: 8, Deleted: true}}}

	got := chatInfoOf("user:8", deleted)

	if got.Title != "Usuário 8" || !got.IsFallbackTitle {
		t.Fatalf("conta sem nome precisa de título: %+v", got)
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
		"user:5":     {ChatID: "user:5", Kind: domain.ChatKindDirect, AccessHash: 55, PhotoID: 500},
		"user:7":     {ChatID: "user:7", Kind: domain.ChatKindDirect},
		"chat:3":     {ChatID: "chat:3", Kind: domain.ChatKindGroup, PhotoID: 300},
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
