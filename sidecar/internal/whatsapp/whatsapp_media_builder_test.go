package whatsapp

import (
	"testing"

	"go.mau.fi/whatsmeow"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

var uploaded = whatsmeow.UploadResponse{
	URL: "https://mmg/x", DirectPath: "/v/x", MediaKey: []byte{1}, FileEncSHA256: []byte{2}, FileSHA256: []byte{3}, FileLength: 42,
}

func outgoing(kind domain.MediaKind, mime string) chat.OutgoingMedia {
	return chat.OutgoingMedia{
		ChatID: anaJID.String(),
		Data:   []byte("dados"),
		Media:  domain.Media{Kind: kind, Mime: mime, FileName: "arquivo.bin", Caption: "legenda", Width: 10, Height: 20},
	}
}

func TestMediaUploadTypeFollowsKind(t *testing.T) {
	cases := map[domain.MediaKind]whatsmeow.MediaType{
		domain.MediaKindImage:    whatsmeow.MediaImage,
		domain.MediaKindSticker:  whatsmeow.MediaImage,
		domain.MediaKindVideo:    whatsmeow.MediaVideo,
		domain.MediaKindAudio:    whatsmeow.MediaAudio,
		domain.MediaKindVoice:    whatsmeow.MediaAudio,
		domain.MediaKindDocument: whatsmeow.MediaDocument,
	}
	for kind, want := range cases {
		if got := mediaSenders[kind].uploadType; got != want {
			t.Errorf("%s sobe como %s, esperava %s", kind, got, want)
		}
	}
}

func TestBuildImageMessageCarriesUploadPreviewAndCaption(t *testing.T) {
	media := outgoing(domain.MediaKindImage, "image/png")
	media.Thumbnail = []byte{0xff}

	got := buildMediaMessage(media, uploaded).GetImageMessage()

	if got.GetURL() != uploaded.URL || got.GetDirectPath() != uploaded.DirectPath || got.GetFileLength() != 42 ||
		string(got.GetMediaKey()) != "\x01" || got.GetMimetype() != "image/png" || got.GetCaption() != "legenda" ||
		got.GetWidth() != 10 || got.GetHeight() != 20 || len(got.GetJPEGThumbnail()) != 1 {
		t.Fatalf("imagem montada errada: %v", got)
	}
}

func TestBuildVoiceMessageIsPTT(t *testing.T) {
	voice := buildMediaMessage(outgoing(domain.MediaKindVoice, "audio/ogg; codecs=opus"), uploaded).GetAudioMessage()
	audio := buildMediaMessage(outgoing(domain.MediaKindAudio, "audio/mpeg"), uploaded).GetAudioMessage()

	if !voice.GetPTT() || voice.GetMimetype() != "audio/ogg; codecs=opus" {
		t.Fatalf("voz precisa ser PTT: %v", voice)
	}
	if audio.GetPTT() || audio.GetMimetype() != "audio/mpeg" {
		t.Fatalf("áudio comum não é PTT: %v", audio)
	}
}

func TestBuildDocumentMessageNamesFile(t *testing.T) {
	doc := buildMediaMessage(outgoing(domain.MediaKindDocument, "application/pdf"), uploaded).GetDocumentMessage()

	if doc.GetFileName() != "arquivo.bin" || doc.GetTitle() != "arquivo.bin" || doc.GetCaption() != "legenda" || doc.GetFileLength() != 42 {
		t.Fatalf("documento montado errado: %v", doc)
	}
}

func TestBuildVideoMessageCarriesCaption(t *testing.T) {
	video := buildMediaMessage(outgoing(domain.MediaKindVideo, "video/mp4"), uploaded).GetVideoMessage()

	if video.GetCaption() != "legenda" || video.GetMimetype() != "video/mp4" || video.GetDirectPath() != uploaded.DirectPath {
		t.Fatalf("vídeo montado errado: %v", video)
	}
}

func TestBuildStickerMessageCarriesSize(t *testing.T) {
	sticker := buildMediaMessage(outgoing(domain.MediaKindSticker, "image/webp"), uploaded).GetStickerMessage()

	if sticker.GetMimetype() != "image/webp" || sticker.GetWidth() != 10 || sticker.GetDirectPath() != uploaded.DirectPath {
		t.Fatalf("figurinha montada errada: %v", sticker)
	}
}

func TestBuildMediaMessageQuotesReplyLikeText(t *testing.T) {
	media := outgoing(domain.MediaKindDocument, "application/pdf")
	media.ReplyTo = &domain.Message{ID: "Q1", SenderID: anaJID.String(), Text: "manda o pdf"}

	info := buildMediaMessage(media, uploaded).GetDocumentMessage().GetContextInfo()

	if info.GetStanzaID() != "Q1" || info.GetParticipant() != anaJID.String() || info.GetQuotedMessage().GetConversation() != "manda o pdf" {
		t.Fatalf("resposta montada errada: %v", info)
	}
}

func TestDownloadableOfFindsMediaPart(t *testing.T) {
	for kind := range mediaSenders {
		msg := buildMediaMessage(outgoing(kind, "x/y"), uploaded)
		part, found := downloadableOf(msg)
		if !found || part.GetDirectPath() != uploaded.DirectPath {
			t.Errorf("%s sem parte baixável", kind)
		}
	}
	if _, found := downloadableOf(buildTextMessage(chat.OutgoingText{Text: "oi"})); found {
		t.Fatal("texto não tem parte baixável")
	}
}
