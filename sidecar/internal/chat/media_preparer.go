package chat

import (
	"bytes"
	"errors"
	"log"
	"strings"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/imaging"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

const (
	voiceMime   = "audio/ogg; codecs=opus"
	stickerMime = "image/webp"
	stickerName = "sticker.webp"
	// oggSniffBytes covers the first Ogg page, where the Opus identification header lives.
	oggSniffBytes = 128
)

// ErrMediaUnavailable means the network no longer has the file (expired or never stored for download).
var ErrMediaUnavailable = errors.New("arquivo indisponível para download")

// OutgoingMedia is a file ready to go: already converted when the kind requires it.
type OutgoingMedia struct {
	ChatID    string
	Data      []byte
	Media     domain.Media
	Thumbnail []byte
	ReplyTo   *domain.Message
}

// mediaPreparers lists the kinds that can be sent and what each needs before going out.
var mediaPreparers = map[domain.MediaKind]func(*OutgoingMedia) error{
	domain.MediaKindImage:    attachPreview,
	domain.MediaKindSticker:  convertSticker,
	domain.MediaKindVoice:    keepVoiceOnlyForOggOpus,
	domain.MediaKindAudio:    func(*OutgoingMedia) error { return nil },
	domain.MediaKindVideo:    func(*OutgoingMedia) error { return nil },
	domain.MediaKindDocument: func(*OutgoingMedia) error { return nil },
}

// attachPreview is best effort: a format the decoder does not know (HEIC) still goes, without preview.
func attachPreview(media *OutgoingMedia) error {
	preview, err := imaging.BuildPreview(media.Data)
	if err != nil {
		log.Printf("[SERVICE] imagem enviada sem miniatura: %v", err)
		return nil
	}
	media.Media.Width = preview.Width
	media.Media.Height = preview.Height
	media.Thumbnail = preview.Thumbnail
	return nil
}

func convertSticker(media *OutgoingMedia) error {
	sticker, err := imaging.ConvertToSticker(media.Data)
	if err != nil {
		log.Printf("[SERVICE] erro ao converter figurinha: %v", err)
		return protocol.NewError(protocol.CodeInvalidRequest,
			"Não foi possível transformar a imagem em figurinha. Use PNG, JPEG, GIF ou WebP.")
	}
	media.Data = sticker
	media.Media.Mime = stickerMime
	media.Media.FileName = stickerName
	media.Media.Width = imaging.StickerSize
	media.Media.Height = imaging.StickerSize
	return nil
}

// keepVoiceOnlyForOggOpus: WhatsApp and Telegram only play voice notes in Ogg/Opus; anything else goes
// as a plain audio file.
func keepVoiceOnlyForOggOpus(media *OutgoingMedia) error {
	if !IsOggOpus(media.Media.Mime, media.Data) {
		media.Media.Kind = domain.MediaKindAudio
		return nil
	}
	media.Media.Mime = voiceMime
	return nil
}

var oggMimes = map[string]bool{"audio/ogg": true, "audio/opus": true}

// IsOggOpus checks the mime and the content: an Ogg stream whose first page carries "OpusHead".
func IsOggOpus(mime string, data []byte) bool {
	base, _, _ := strings.Cut(mime, ";")
	if !oggMimes[strings.ToLower(strings.TrimSpace(base))] || !bytes.HasPrefix(data, []byte("OggS")) {
		return false
	}
	return bytes.Contains(data[:min(len(data), oggSniffBytes)], []byte("OpusHead"))
}
