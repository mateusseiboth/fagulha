package whatsapp

import (
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// mediaSender is how one kind goes out: which encryption keys the upload uses and which message
// carries it.
type mediaSender struct {
	uploadType whatsmeow.MediaType
	build      func(media chat.OutgoingMedia, up whatsmeow.UploadResponse, reply *waE2E.ContextInfo) *waE2E.Message
}

// mediaSenders: stickers use the image keys; voice and audio share the audio message, PTT marks voice.
var mediaSenders = map[domain.MediaKind]mediaSender{
	domain.MediaKindImage:    {whatsmeow.MediaImage, buildImageMessage},
	domain.MediaKindSticker:  {whatsmeow.MediaImage, buildStickerMessage},
	domain.MediaKindVideo:    {whatsmeow.MediaVideo, buildVideoMessage},
	domain.MediaKindAudio:    {whatsmeow.MediaAudio, buildAudioMessage(false)},
	domain.MediaKindVoice:    {whatsmeow.MediaAudio, buildAudioMessage(true)},
	domain.MediaKindDocument: {whatsmeow.MediaDocument, buildDocumentMessage},
}

func buildMediaMessage(media chat.OutgoingMedia, up whatsmeow.UploadResponse) *waE2E.Message {
	return mediaSenders[media.Media.Kind].build(media, up, buildReplyContext(media.ReplyTo))
}

func buildImageMessage(media chat.OutgoingMedia, up whatsmeow.UploadResponse, reply *waE2E.ContextInfo) *waE2E.Message {
	return &waE2E.Message{ImageMessage: &waE2E.ImageMessage{
		URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey,
		FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength),
		Mimetype: proto.String(media.Media.Mime), Caption: optionalString(media.Media.Caption),
		Width: optionalUint32(media.Media.Width), Height: optionalUint32(media.Media.Height),
		JPEGThumbnail: media.Thumbnail, ContextInfo: reply,
	}}
}

func buildStickerMessage(media chat.OutgoingMedia, up whatsmeow.UploadResponse, reply *waE2E.ContextInfo) *waE2E.Message {
	return &waE2E.Message{StickerMessage: &waE2E.StickerMessage{
		URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey,
		FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength),
		Mimetype: proto.String(media.Media.Mime), Width: optionalUint32(media.Media.Width),
		Height: optionalUint32(media.Media.Height), ContextInfo: reply,
	}}
}

func buildVideoMessage(media chat.OutgoingMedia, up whatsmeow.UploadResponse, reply *waE2E.ContextInfo) *waE2E.Message {
	return &waE2E.Message{VideoMessage: &waE2E.VideoMessage{
		URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey,
		FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength),
		Mimetype: proto.String(media.Media.Mime), Caption: optionalString(media.Media.Caption), ContextInfo: reply,
	}}
}

func buildAudioMessage(isVoice bool) func(chat.OutgoingMedia, whatsmeow.UploadResponse, *waE2E.ContextInfo) *waE2E.Message {
	return func(media chat.OutgoingMedia, up whatsmeow.UploadResponse, reply *waE2E.ContextInfo) *waE2E.Message {
		return &waE2E.Message{AudioMessage: &waE2E.AudioMessage{
			URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey,
			FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength),
			Mimetype: proto.String(media.Media.Mime), PTT: proto.Bool(isVoice), ContextInfo: reply,
		}}
	}
}

func buildDocumentMessage(media chat.OutgoingMedia, up whatsmeow.UploadResponse, reply *waE2E.ContextInfo) *waE2E.Message {
	return &waE2E.Message{DocumentMessage: &waE2E.DocumentMessage{
		URL: proto.String(up.URL), DirectPath: proto.String(up.DirectPath), MediaKey: up.MediaKey,
		FileEncSHA256: up.FileEncSHA256, FileSHA256: up.FileSHA256, FileLength: proto.Uint64(up.FileLength),
		Mimetype: proto.String(media.Media.Mime), FileName: proto.String(media.Media.FileName),
		Title: proto.String(media.Media.FileName), Caption: optionalString(media.Media.Caption), ContextInfo: reply,
	}}
}

func optionalString(value string) *string {
	if value == "" {
		return nil
	}
	return proto.String(value)
}

func optionalUint32(value int) *uint32 {
	if value <= 0 {
		return nil
	}
	return proto.Uint32(uint32(value))
}

// mediaPart reads one downloadable part of a message and rebuilds a message holding only that part,
// without the quote: the rest is not needed to download the file later.
type mediaPart struct {
	find func(*waE2E.Message) (whatsmeow.DownloadableMessage, bool)
	keep func(*waE2E.Message) *waE2E.Message
}

var mediaParts = []mediaPart{
	{
		find: func(m *waE2E.Message) (whatsmeow.DownloadableMessage, bool) {
			p := m.GetImageMessage()
			return p, p != nil
		},
		keep: func(m *waE2E.Message) *waE2E.Message {
			p := proto.CloneOf(m.GetImageMessage())
			p.ContextInfo = nil
			return &waE2E.Message{ImageMessage: p}
		},
	},
	{
		find: func(m *waE2E.Message) (whatsmeow.DownloadableMessage, bool) {
			p := m.GetStickerMessage()
			return p, p != nil
		},
		keep: func(m *waE2E.Message) *waE2E.Message {
			p := proto.CloneOf(m.GetStickerMessage())
			p.ContextInfo = nil
			return &waE2E.Message{StickerMessage: p}
		},
	},
	{
		find: func(m *waE2E.Message) (whatsmeow.DownloadableMessage, bool) {
			p := m.GetAudioMessage()
			return p, p != nil
		},
		keep: func(m *waE2E.Message) *waE2E.Message {
			p := proto.CloneOf(m.GetAudioMessage())
			p.ContextInfo = nil
			return &waE2E.Message{AudioMessage: p}
		},
	},
	{
		find: func(m *waE2E.Message) (whatsmeow.DownloadableMessage, bool) {
			p := m.GetVideoMessage()
			return p, p != nil
		},
		keep: func(m *waE2E.Message) *waE2E.Message {
			p := proto.CloneOf(m.GetVideoMessage())
			p.ContextInfo = nil
			return &waE2E.Message{VideoMessage: p}
		},
	},
	{
		find: func(m *waE2E.Message) (whatsmeow.DownloadableMessage, bool) {
			p := m.GetDocumentMessage()
			return p, p != nil
		},
		keep: func(m *waE2E.Message) *waE2E.Message {
			p := proto.CloneOf(m.GetDocumentMessage())
			p.ContextInfo = nil
			return &waE2E.Message{DocumentMessage: p}
		},
	},
}

// downloadableOf returns the part whatsmeow.Download needs.
func downloadableOf(msg *waE2E.Message) (whatsmeow.DownloadableMessage, bool) {
	for _, part := range mediaParts {
		if found, ok := part.find(msg); ok {
			return found, true
		}
	}
	return nil, false
}

// onlyMediaOf strips a message down to its downloadable part; false when it has none.
func onlyMediaOf(msg *waE2E.Message) (*waE2E.Message, bool) {
	for _, part := range mediaParts {
		if _, ok := part.find(msg); ok {
			return part.keep(msg), true
		}
	}
	return nil, false
}
