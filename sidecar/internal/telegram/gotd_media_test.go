package telegram

import (
	"context"
	"errors"
	"testing"

	"github.com/gotd/td/tg"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

var uploadedFile = &tg.InputFile{ID: 1, Parts: 1, Name: "a"}

func outgoingTo(chatID string, kind domain.MediaKind, mime string) chat.OutgoingMedia {
	return chat.OutgoingMedia{
		ChatID: chatID,
		Data:   []byte("dados"),
		Media:  domain.Media{Kind: kind, Mime: mime, FileName: "a.bin", Caption: "legenda", Width: 512, Height: 512},
	}
}

func uploadedDocumentOf(t *testing.T, media tg.InputMediaClass) *tg.InputMediaUploadedDocument {
	t.Helper()
	doc, ok := media.(*tg.InputMediaUploadedDocument)
	if !ok {
		t.Fatalf("esperava documento, veio %T", media)
	}
	return doc
}

func attributeOf[T tg.DocumentAttributeClass](attrs []tg.DocumentAttributeClass) (T, bool) {
	for _, attr := range attrs {
		if typed, ok := attr.(T); ok {
			return typed, true
		}
	}
	var zero T
	return zero, false
}

func TestImageGoesAsUploadedPhoto(t *testing.T) {
	media := buildInputMedia(uploadedFile, outgoingTo("user:5", domain.MediaKindImage, "image/png").Media)

	if photo, ok := media.(*tg.InputMediaUploadedPhoto); !ok || photo.File != uploadedFile {
		t.Fatalf("imagem precisa ir como foto: %#v", media)
	}
}

func TestVoiceAndAudioAttributes(t *testing.T) {
	voice := uploadedDocumentOf(t, buildInputMedia(uploadedFile, domain.Media{Kind: domain.MediaKindVoice, Mime: "audio/ogg; codecs=opus", FileName: "v.ogg"}))
	if audio, ok := attributeOf[*tg.DocumentAttributeAudio](voice.Attributes); !ok || !audio.Voice || voice.MimeType != "audio/ogg" {
		t.Fatalf("voz precisa do atributo de voz e mime ogg: %#v", voice)
	}

	audio := uploadedDocumentOf(t, buildInputMedia(uploadedFile, domain.Media{Kind: domain.MediaKindAudio, Mime: "audio/mpeg", FileName: "m.mp3"}))
	if attr, ok := attributeOf[*tg.DocumentAttributeAudio](audio.Attributes); !ok || attr.Voice {
		t.Fatalf("áudio comum não é voz: %#v", audio)
	}
}

func TestVideoAndStickerAttributes(t *testing.T) {
	video := uploadedDocumentOf(t, buildInputMedia(uploadedFile, domain.Media{Kind: domain.MediaKindVideo, Mime: "video/mp4", FileName: "v.mp4"}))
	if attr, ok := attributeOf[*tg.DocumentAttributeVideo](video.Attributes); !ok || !attr.SupportsStreaming {
		t.Fatalf("vídeo precisa do atributo de vídeo: %#v", video)
	}

	sticker := uploadedDocumentOf(t, buildInputMedia(uploadedFile, domain.Media{Kind: domain.MediaKindSticker, Mime: "image/webp", FileName: "sticker.webp", Width: 512, Height: 512}))
	_, isSticker := attributeOf[*tg.DocumentAttributeSticker](sticker.Attributes)
	size, hasSize := attributeOf[*tg.DocumentAttributeImageSize](sticker.Attributes)
	if !isSticker || !hasSize || size.W != 512 || sticker.MimeType != "image/webp" {
		t.Fatalf("figurinha montada errada: %#v", sticker)
	}
}

func TestDocumentGoesAsFile(t *testing.T) {
	doc := uploadedDocumentOf(t, buildInputMedia(uploadedFile, domain.Media{Kind: domain.MediaKindDocument, Mime: "application/pdf", FileName: "nota.pdf"}))
	name, hasName := attributeOf[*tg.DocumentAttributeFilename](doc.Attributes)
	if !doc.ForceFile || !hasName || name.FileName != "nota.pdf" {
		t.Fatalf("documento montado errado: %#v", doc)
	}
}

func TestBuildSendMediaRequestCarriesCaptionAndReply(t *testing.T) {
	media := outgoingTo("user:5", domain.MediaKindDocument, "application/pdf")
	media.ReplyTo = &domain.Message{ID: "40"}
	peer := peerRecord{ChatID: "user:5", Kind: domain.ChatKindDirect, AccessHash: 55}

	request, err := buildSendMediaRequest(peer, media, uploadedFile)
	if err != nil {
		t.Fatalf("erro ao montar envio: %v", err)
	}

	reply, isReply := request.ReplyTo.(*tg.InputReplyToMessage)
	if request.Message != "legenda" || request.RandomID == 0 || !isReply || reply.ReplyToMsgID != 40 {
		t.Fatalf("envio montado errado: %#v", request)
	}
	if user, ok := request.Peer.(*tg.InputPeerUser); !ok || user.AccessHash != 55 {
		t.Fatalf("destino errado: %#v", request.Peer)
	}
}

func TestFileLocationOfPhotoUsesLargestSize(t *testing.T) {
	media := &tg.MessageMediaPhoto{}
	media.SetPhoto(&tg.Photo{ID: 7, AccessHash: 8, FileReference: []byte{1}, Sizes: []tg.PhotoSizeClass{
		&tg.PhotoSize{Type: "x", W: 800, H: 600, Size: 10},
		&tg.PhotoSize{Type: "s", W: 90, H: 90, Size: 1},
	}})

	location, found := fileLocationOf(media)

	photo, ok := location.(*tg.InputPhotoFileLocation)
	if !found || !ok || photo.ID != 7 || photo.AccessHash != 8 || photo.ThumbSize != "x" {
		t.Fatalf("local da foto inesperado: %#v", location)
	}
}

func TestFileLocationOfDocumentAndOthers(t *testing.T) {
	media := &tg.MessageMediaDocument{}
	media.SetDocument(&tg.Document{ID: 3, AccessHash: 4, FileReference: []byte{2}})

	location, found := fileLocationOf(media)
	_, foundGeo := fileLocationOf(&tg.MessageMediaGeo{})

	doc, ok := location.(*tg.InputDocumentFileLocation)
	if !found || !ok || doc.ID != 3 || doc.AccessHash != 4 {
		t.Fatalf("local do documento inesperado: %#v", location)
	}
	if foundGeo {
		t.Fatal("localização não tem arquivo")
	}
}

func TestBuildAvatarLocation(t *testing.T) {
	_, none := buildAvatarLocation(peerRecord{ChatID: "user:5", AccessHash: 55})
	location, found := buildAvatarLocation(peerRecord{ChatID: "user:5", AccessHash: 55, PhotoID: 500})

	photo, ok := location.(*tg.InputPeerPhotoFileLocation)
	if none || !found || !ok || photo.PhotoID != 500 || photo.Big {
		t.Fatalf("local da foto de perfil inesperado: %#v", location)
	}
}

// fakeMessagesAPI answers getMessages from memory.
type fakeMessagesAPI struct {
	messages     []tg.MessageClass
	err          error
	channelCalls int
	privateCalls int
}

func (f *fakeMessagesAPI) MessagesGetMessages(context.Context, []tg.InputMessageClass) (tg.MessagesMessagesClass, error) {
	f.privateCalls++
	return &tg.MessagesMessages{Messages: f.messages}, f.err
}

func (f *fakeMessagesAPI) ChannelsGetMessages(context.Context, *tg.ChannelsGetMessagesRequest) (tg.MessagesMessagesClass, error) {
	f.channelCalls++
	return &tg.MessagesChannelMessages{Messages: f.messages}, f.err
}

func TestFetchMessageMediaRefreshesFromServer(t *testing.T) {
	withMedia := &tg.Message{ID: 30}
	withMedia.SetMedia(&tg.MessageMediaPhoto{})
	api := &fakeMessagesAPI{messages: []tg.MessageClass{withMedia}}

	media, err := fetchMessageMedia(context.Background(), api, peerRecord{ChatID: "user:5"}, 30)
	_, errChannel := fetchMessageMedia(context.Background(), api, peerRecord{ChatID: "channel:9", AccessHash: 99}, 30)

	if err != nil || media == nil || errChannel != nil || api.privateCalls != 1 || api.channelCalls != 1 {
		t.Fatalf("busca da mídia inesperada: %v / %v", err, errChannel)
	}
}

func TestFetchMessageMediaOfDeletedMessageIsUnavailable(t *testing.T) {
	api := &fakeMessagesAPI{messages: []tg.MessageClass{&tg.MessageEmpty{ID: 30}}}

	_, err := fetchMessageMedia(context.Background(), api, peerRecord{ChatID: "user:5"}, 30)

	if !errors.Is(err, chat.ErrMediaUnavailable) {
		t.Fatalf("mensagem apagada não tem arquivo: %v", err)
	}
}
