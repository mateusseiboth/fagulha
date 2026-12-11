package chat_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/image/webp"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

type mediaFixture struct {
	service   *chat.ChatService
	emitter   *testkit.RecordingEmitter
	messenger *fakeMessenger
	handlers  provider.HandlerMap
	connected bool
}

func newMediaFixture(t *testing.T) *mediaFixture {
	t.Helper()
	service, emitter := newService(t)
	f := &mediaFixture{
		service:   service,
		emitter:   emitter,
		messenger: &fakeMessenger{sent: chat.SentMessage{ID: "S1", Timestamp: 500, SenderID: "eu", ChatKind: domain.ChatKindDirect}},
		connected: true,
	}
	f.handlers = chat.NewMessagingHandlers(chat.MessagingConfig{
		Service:          service,
		Messenger:        f.messenger,
		RequireConnected: f.requireConnected,
		AccountName:      func() string { return "Eu" },
	})
	return f
}

func (f *mediaFixture) requireConnected() error {
	if f.connected {
		return nil
	}
	return protocol.NewError(protocol.CodeNotConnected, "Desconectado.")
}

func (f *mediaFixture) call(method string, params any) (any, error) {
	raw, _ := json.Marshal(params)
	return f.handlers.Handle(context.Background(), method, raw)
}

func writeTemp(t *testing.T, name string, data []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatalf("erro ao gravar arquivo de teste: %v", err)
	}
	return path
}

func pngBytes(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for i := range img.Pix {
		img.Pix[i] = 200
	}
	img.Set(0, 0, color.NRGBA{A: 255})
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

// oggOpus is the start of a real Ogg page carrying the Opus identification header.
var oggOpus = append([]byte("OggS\x00\x02"+strings.Repeat("\x00", 20)+"\x01\x13"), []byte("OpusHead\x01\x01")...)

func TestSendMediaRequiresConnection(t *testing.T) {
	f := newMediaFixture(t)
	f.connected = false

	_, err := f.call("messages.sendMedia", map[string]any{"chatId": "c1", "path": "/x", "kind": "image", "mime": "image/png"})

	assertCode(t, err, protocol.CodeNotConnected)
}

func TestSendMediaValidatesParams(t *testing.T) {
	f := newMediaFixture(t)
	file := writeTemp(t, "a.bin", []byte("x"))
	cases := []map[string]any{
		{"path": file, "kind": "document", "mime": "application/pdf"},
		{"chatId": "c1", "kind": "document", "mime": "application/pdf"},
		{"chatId": "c1", "path": file, "kind": "gif", "mime": "image/gif"},
		{"chatId": "c1", "path": filepath.Join(t.TempDir(), "sumiu.pdf"), "kind": "document", "mime": "application/pdf"},
	}
	for _, params := range cases {
		_, err := f.call("messages.sendMedia", params)
		assertCode(t, err, protocol.CodeInvalidRequest)
	}
}

func sendImage(t *testing.T, f *mediaFixture, data []byte) domain.Message {
	t.Helper()
	result, err := f.call("messages.sendMedia", map[string]any{
		"chatId": "c1", "path": writeTemp(t, "foto.png", data), "kind": "image", "mime": "image/png", "caption": "olha",
	})
	if err != nil {
		t.Fatalf("envio falhou: %v", err)
	}
	return result.(domain.Message)
}

func TestSendImageCarriesPreviewToNetwork(t *testing.T) {
	f := newMediaFixture(t)
	data := pngBytes(t, 400, 200)

	sendImage(t, f, data)

	sent := f.messenger.lastMedia
	if !bytes.Equal(sent.Data, data) || sent.Media.Width != 400 || sent.Media.Height != 200 || len(sent.Thumbnail) == 0 {
		t.Fatalf("mídia enviada inesperada: %+v", sent.Media)
	}
}

func TestSendImageReturnsOwnMessageWithCaption(t *testing.T) {
	f := newMediaFixture(t)
	data := pngBytes(t, 400, 200)

	msg := sendImage(t, f, data)

	if msg.ID != "S1" || !msg.FromMe || msg.SenderName != "Eu" || msg.Text != "" || msg.Media.Caption != "olha" {
		t.Fatalf("mensagem devolvida inesperada: %+v", msg)
	}
	thumbnail := base64.StdEncoding.EncodeToString(f.messenger.lastMedia.Thumbnail)
	if msg.Media.Thumbnail != thumbnail || msg.Media.Size != int64(len(data)) {
		t.Fatalf("miniatura ou tamanho ausentes: %+v", msg.Media)
	}
}

func TestSendImageKeepsLocalCopyInHistory(t *testing.T) {
	f := newMediaFixture(t)
	data := pngBytes(t, 40, 20)

	msg := sendImage(t, f, data)

	copied, err := os.ReadFile(msg.Media.Path)
	if err != nil || !bytes.Equal(copied, data) || filepath.Base(msg.Media.Path) != "S1-foto.png" {
		t.Fatalf("o arquivo enviado precisa ficar na pasta de mídia: %s (%v)", msg.Media.Path, err)
	}
	stored, _ := f.service.FindMessage(context.Background(), "c1", "S1")
	if stored.Media == nil || stored.Media.Path != msg.Media.Path {
		t.Fatalf("mensagem enviada precisa entrar no histórico: %+v", stored)
	}
}

func TestSendMediaQuotesReply(t *testing.T) {
	f := newMediaFixture(t)
	_ = f.service.ReceiveMessage(context.Background(), direct, incoming("m1", 10))

	result, err := f.call("messages.sendMedia", map[string]any{
		"chatId": "c1", "path": writeTemp(t, "a.pdf", []byte("%PDF")), "kind": "document", "mime": "application/pdf",
		"replyToId": "m1",
	})

	if err != nil || f.messenger.lastMedia.ReplyTo == nil || f.messenger.lastMedia.ReplyTo.ID != "m1" {
		t.Fatalf("resposta não chegou ao envio: %v", err)
	}
	if msg := result.(domain.Message); msg.ReplyTo == nil || msg.ReplyTo.Text != "oi" || msg.Media.FileName != "a.pdf" {
		t.Fatalf("mensagem devolvida sem citação ou nome: %+v", msg)
	}
}

func TestSendStickerConvertsToWebP512(t *testing.T) {
	f := newMediaFixture(t)

	result, err := f.call("messages.sendMedia", map[string]any{
		"chatId": "c1", "path": writeTemp(t, "f.png", pngBytes(t, 50, 100)), "kind": "sticker", "mime": "image/png",
	})
	if err != nil {
		t.Fatalf("figurinha falhou: %v", err)
	}

	sent := f.messenger.lastMedia
	img, decodeErr := webp.Decode(bytes.NewReader(sent.Data))
	if decodeErr != nil || img.Bounds().Dx() != 512 || img.Bounds().Dy() != 512 {
		t.Fatalf("figurinha precisa ser webp 512x512: %v", decodeErr)
	}
	if msg := result.(domain.Message); msg.Media.Mime != "image/webp" || msg.Media.Kind != domain.MediaKindSticker {
		t.Fatalf("figurinha devolvida inesperada: %+v", msg.Media)
	}
}

func TestSendStickerFromWhatIsNotImageIsRejected(t *testing.T) {
	f := newMediaFixture(t)

	_, err := f.call("messages.sendMedia", map[string]any{
		"chatId": "c1", "path": writeTemp(t, "f.png", []byte("nada")), "kind": "sticker", "mime": "image/png",
	})

	assertCode(t, err, protocol.CodeInvalidRequest)
}

func TestVoiceStaysVoiceOnlyForOggOpus(t *testing.T) {
	cases := []struct {
		mime string
		data []byte
		want domain.MediaKind
	}{
		{"audio/ogg", oggOpus, domain.MediaKindVoice},
		{"audio/ogg; codecs=opus", oggOpus, domain.MediaKindVoice},
		{"audio/mpeg", []byte("ID3mp3"), domain.MediaKindAudio},
		{"audio/ogg", []byte("OggS\x00vorbis"), domain.MediaKindAudio},
		{"audio/webm", oggOpus, domain.MediaKindAudio},
	}
	for _, c := range cases {
		f := newMediaFixture(t)
		_, err := f.call("messages.sendMedia", map[string]any{
			"chatId": "c1", "path": writeTemp(t, "v", c.data), "kind": "voice", "mime": c.mime,
		})
		if err != nil || f.messenger.lastMedia.Media.Kind != c.want {
			t.Errorf("voz %s virou %s (%v), esperava %s", c.mime, f.messenger.lastMedia.Media.Kind, err, c.want)
		}
	}
}

func TestSendMediaNetworkFailureIsInternal(t *testing.T) {
	f := newMediaFixture(t)
	f.messenger.sendErr = errors.New("rede caiu")

	_, err := f.call("messages.sendMedia", map[string]any{
		"chatId": "c1", "path": writeTemp(t, "a.pdf", []byte("%PDF")), "kind": "document", "mime": "application/pdf",
	})

	assertCode(t, err, protocol.CodeInternal)
}

func receiveMedia(t *testing.T, f *mediaFixture, media *domain.Media) {
	t.Helper()
	msg := incoming("m1", 10)
	msg.Media = media
	if err := f.service.ReceiveMessage(context.Background(), direct, msg); err != nil {
		t.Fatalf("erro ao receber: %v", err)
	}
}

func TestDownloadMediaSavesFileAndRemembersPath(t *testing.T) {
	f := newMediaFixture(t)
	receiveMedia(t, f, &domain.Media{Kind: domain.MediaKindDocument, Mime: "application/pdf", FileName: "../nota.pdf"})
	f.messenger.download = []byte("%PDF-1.7")

	result, err := f.call("media.download", map[string]any{"chatId": "c1", "messageId": "m1"})
	if err != nil {
		t.Fatalf("download falhou: %v", err)
	}

	path := result.(chat.PathResult).Path
	if filepath.Base(path) != "m1-_nota.pdf" || filepath.Base(filepath.Dir(path)) != "c1" {
		t.Fatalf("caminho inesperado: %s", path)
	}
	if got, _ := os.ReadFile(path); string(got) != "%PDF-1.7" {
		t.Fatalf("conteúdo baixado inesperado: %q", got)
	}
	stored, _ := f.service.FindMessage(context.Background(), "c1", "m1")
	if stored.Media.Path != path {
		t.Fatalf("histórico sem o caminho: %+v", stored.Media)
	}
	again, _ := f.call("media.download", map[string]any{"chatId": "c1", "messageId": "m1"})
	if again.(chat.PathResult).Path != path || f.messenger.downloads != 1 {
		t.Fatalf("arquivo já baixado não baixa de novo: %d downloads", f.messenger.downloads)
	}
}

func TestDownloadMediaErrors(t *testing.T) {
	f := newMediaFixture(t)
	_ = f.service.ReceiveMessage(context.Background(), direct, incoming("texto", 5))
	receiveMedia(t, f, &domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg"})

	_, errText := f.call("media.download", map[string]any{"chatId": "c1", "messageId": "texto"})
	_, errMissing := f.call("media.download", map[string]any{"chatId": "c1", "messageId": "nada"})
	f.messenger.downloadErr = chat.ErrMediaUnavailable
	_, errUnavailable := f.call("media.download", map[string]any{"chatId": "c1", "messageId": "m1"})
	f.connected = false
	_, errOffline := f.call("media.download", map[string]any{"chatId": "c1", "messageId": "m1"})

	assertCode(t, errText, protocol.CodeInvalidRequest)
	assertCode(t, errMissing, protocol.CodeNotFound)
	assertCode(t, errUnavailable, protocol.CodeNotFound)
	assertCode(t, errOffline, protocol.CodeNotConnected)
}

func TestAvatarDownloadsOnceAndEmitsChat(t *testing.T) {
	f := newMediaFixture(t)
	_ = f.service.ReceiveMessage(context.Background(), direct, incoming("m1", 10))
	f.messenger.avatar = []byte("jpeg")

	first, err := f.call("avatar", map[string]any{"chatId": "c1"})
	second, _ := f.call("avatar", map[string]any{"chatId": "c1"})

	path := first.(chat.AvatarResult).Path
	if err != nil || path == "" || second.(chat.AvatarResult).Path != path || f.messenger.avatarCalls != 1 {
		t.Fatalf("foto inesperada: %q, chamadas %d (%v)", path, f.messenger.avatarCalls, err)
	}
	last, _ := f.emitter.LastNamed("whatsapp.chat")
	if last.Data.(domain.Chat).AvatarPath != path {
		t.Fatalf("evento de chat sem foto: %+v", last.Data)
	}
	chats, _ := f.service.ListChats(context.Background())
	if chats[0].AvatarPath != path {
		t.Fatalf("lista de chats sem foto: %+v", chats[0])
	}
}

func TestAvatarWithoutPhotoReturnsEmptyAndIsCached(t *testing.T) {
	f := newMediaFixture(t)

	result, err := f.call("avatar", map[string]any{"chatId": "c1"})
	_, _ = f.call("avatar", map[string]any{"chatId": "c1"})

	raw, _ := json.Marshal(result)
	if err != nil || string(raw) != `{}` || f.messenger.avatarCalls != 1 {
		t.Fatalf("contato sem foto: %s, chamadas %d (%v)", raw, f.messenger.avatarCalls, err)
	}
}

func TestAvatarOfflineOrFailingNeverBreaksTheList(t *testing.T) {
	f := newMediaFixture(t)
	f.connected = false

	offline, errOffline := f.call("avatar", map[string]any{"chatId": "c1"})
	f.connected = true
	f.messenger.avatarErr = errors.New("rede caiu")
	failing, errFailing := f.call("avatar", map[string]any{"chatId": "c1"})

	if errOffline != nil || errFailing != nil || offline.(chat.AvatarResult).Path != "" || failing.(chat.AvatarResult).Path != "" {
		t.Fatalf("foto indisponível responde vazio: %v / %v", errOffline, errFailing)
	}
	if f.messenger.avatarCalls != 1 {
		t.Fatalf("desconectado não chama a rede: %d", f.messenger.avatarCalls)
	}
}

func TestAvatarRequiresChatID(t *testing.T) {
	f := newMediaFixture(t)

	_, err := f.call("avatar", map[string]any{})

	assertCode(t, err, protocol.CodeInvalidRequest)
}
