package telegram

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/gotd/td/telegram/downloader"
	"github.com/gotd/td/telegram/uploader"
	"github.com/gotd/td/tg"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

type inputMediaBuilder func(file tg.InputFileClass, media domain.Media) tg.InputMediaClass

// inputMediaBuilders: a photo goes compressed as photo; everything else is a document whose attributes
// tell Telegram how to show it (voice note, player, sticker, plain file).
var inputMediaBuilders = map[domain.MediaKind]inputMediaBuilder{
	domain.MediaKindImage: func(file tg.InputFileClass, _ domain.Media) tg.InputMediaClass {
		return &tg.InputMediaUploadedPhoto{File: file}
	},
	domain.MediaKindVoice: buildUploadedDocument(func(m domain.Media) []tg.DocumentAttributeClass {
		return []tg.DocumentAttributeClass{&tg.DocumentAttributeAudio{Voice: true, Duration: m.DurationSeconds}}
	}),
	domain.MediaKindAudio: buildUploadedDocument(func(m domain.Media) []tg.DocumentAttributeClass {
		return []tg.DocumentAttributeClass{&tg.DocumentAttributeAudio{Duration: m.DurationSeconds}}
	}),
	domain.MediaKindVideo: buildUploadedDocument(func(m domain.Media) []tg.DocumentAttributeClass {
		return []tg.DocumentAttributeClass{&tg.DocumentAttributeVideo{SupportsStreaming: true, W: m.Width, H: m.Height}}
	}),
	domain.MediaKindSticker: buildUploadedDocument(func(m domain.Media) []tg.DocumentAttributeClass {
		return []tg.DocumentAttributeClass{
			&tg.DocumentAttributeSticker{Stickerset: &tg.InputStickerSetEmpty{}},
			&tg.DocumentAttributeImageSize{W: m.Width, H: m.Height},
		}
	}),
	domain.MediaKindDocument: func(file tg.InputFileClass, media domain.Media) tg.InputMediaClass {
		document := buildUploadedDocument(nil)(file, media).(*tg.InputMediaUploadedDocument)
		document.ForceFile = true
		return document
	},
}

func buildUploadedDocument(attributes func(domain.Media) []tg.DocumentAttributeClass) inputMediaBuilder {
	return func(file tg.InputFileClass, media domain.Media) tg.InputMediaClass {
		all := []tg.DocumentAttributeClass{&tg.DocumentAttributeFilename{FileName: media.FileName}}
		if attributes != nil {
			all = append(all, attributes(media)...)
		}
		return &tg.InputMediaUploadedDocument{File: file, MimeType: baseMime(media.Mime), Attributes: all}
	}
}

// baseMime drops parameters ("audio/ogg; codecs=opus" -> "audio/ogg"): Telegram wants the bare type.
func baseMime(mime string) string {
	base, _, _ := strings.Cut(mime, ";")
	return strings.TrimSpace(base)
}

func buildInputMedia(file tg.InputFileClass, media domain.Media) tg.InputMediaClass {
	return inputMediaBuilders[media.Kind](file, media)
}

func buildSendMediaRequest(peer peerRecord, media chat.OutgoingMedia, file tg.InputFileClass) (*tg.MessagesSendMediaRequest, error) {
	inputPeer, err := buildInputPeer(peer)
	if err != nil {
		return nil, err
	}
	randomID, err := buildRandomID()
	if err != nil {
		return nil, err
	}
	request := &tg.MessagesSendMediaRequest{
		Peer:     inputPeer,
		Media:    buildInputMedia(file, media.Media),
		Message:  media.Media.Caption,
		RandomID: randomID,
	}
	if media.ReplyTo != nil {
		request.SetReplyTo(&tg.InputReplyToMessage{ReplyToMsgID: parseMessageID(media.ReplyTo.ID)})
	}
	return request, nil
}

var fileLocators = map[uint32]func(tg.MessageMediaClass) (tg.InputFileLocationClass, bool){
	tg.MessageMediaPhotoTypeID: func(media tg.MessageMediaClass) (tg.InputFileLocationClass, bool) {
		photo, found := photoOf(media)
		if !found {
			return nil, false
		}
		size, hasSize := largestPhotoSize(photo.Sizes)
		if !hasSize {
			return nil, false
		}
		return &tg.InputPhotoFileLocation{
			ID: photo.ID, AccessHash: photo.AccessHash, FileReference: photo.FileReference, ThumbSize: size.kind,
		}, true
	},
	tg.MessageMediaDocumentTypeID: func(media tg.MessageMediaClass) (tg.InputFileLocationClass, bool) {
		document, found := documentOf(media)
		if !found {
			return nil, false
		}
		return &tg.InputDocumentFileLocation{
			ID: document.ID, AccessHash: document.AccessHash, FileReference: document.FileReference,
		}, true
	},
}

// fileLocationOf is where the file of a message is: the largest size of a photo, or the document.
func fileLocationOf(media tg.MessageMediaClass) (tg.InputFileLocationClass, bool) {
	locate, supported := fileLocators[media.TypeID()]
	if !supported {
		return nil, false
	}
	return locate(media)
}

// buildAvatarLocation asks for the small (160 px) profile photo; false when the peer has none.
func buildAvatarLocation(peer peerRecord) (tg.InputFileLocationClass, bool) {
	if peer.PhotoID == 0 {
		return nil, false
	}
	inputPeer, err := buildInputPeer(peer)
	if err != nil {
		return nil, false
	}
	return &tg.InputPeerPhotoFileLocation{Peer: inputPeer, PhotoID: peer.PhotoID}, true
}

// messagesAPI is the part of tg.Client that reads messages by id.
type messagesAPI interface {
	MessagesGetMessages(ctx context.Context, id []tg.InputMessageClass) (tg.MessagesMessagesClass, error)
	ChannelsGetMessages(ctx context.Context, request *tg.ChannelsGetMessagesRequest) (tg.MessagesMessagesClass, error)
}

var messageFetchers = map[string]func(context.Context, messagesAPI, peerRecord, []tg.InputMessageClass) (tg.MessagesMessagesClass, error){
	peerTypeUser: fetchPrivateMessages,
	peerTypeChat: fetchPrivateMessages,
	peerTypeChannel: func(ctx context.Context, api messagesAPI, peer peerRecord, ids []tg.InputMessageClass) (tg.MessagesMessagesClass, error) {
		_, channelID, err := parseChatID(peer.ChatID)
		if err != nil {
			return nil, err
		}
		channel := &tg.InputChannel{ChannelID: channelID, AccessHash: peer.AccessHash}
		return api.ChannelsGetMessages(ctx, &tg.ChannelsGetMessagesRequest{Channel: channel, ID: ids})
	},
}

func fetchPrivateMessages(ctx context.Context, api messagesAPI, _ peerRecord, ids []tg.InputMessageClass) (tg.MessagesMessagesClass, error) {
	return api.MessagesGetMessages(ctx, ids)
}

// fetchMessageMedia reads the message again from the server: the file reference saved with an old
// message expires, a fresh copy always downloads.
func fetchMessageMedia(ctx context.Context, api messagesAPI, peer peerRecord, id int) (tg.MessageMediaClass, error) {
	peerType, _, err := parseChatID(peer.ChatID)
	if err != nil {
		return nil, err
	}
	result, err := messageFetchers[peerType](ctx, api, peer, []tg.InputMessageClass{&tg.InputMessageID{ID: id}})
	if err != nil {
		return nil, fmt.Errorf("erro ao buscar mensagem %d no Telegram: %w", id, err)
	}
	messages, modified := result.AsModified()
	if !modified {
		return nil, fmt.Errorf("mensagem %d: %w", id, chat.ErrMediaUnavailable)
	}
	return findMedia(messages.GetMessages(), id)
}

func findMedia(messages []tg.MessageClass, id int) (tg.MessageMediaClass, error) {
	for _, messageClass := range messages {
		msg, ok := messageClass.(*tg.Message)
		if !ok || msg.ID != id {
			continue
		}
		if media, hasMedia := msg.GetMedia(); hasMedia {
			return media, nil
		}
	}
	return nil, fmt.Errorf("mensagem %d: %w", id, chat.ErrMediaUnavailable)
}

func (c *gotdClient) SendMedia(ctx context.Context, media chat.OutgoingMedia) (chat.SentMessage, error) {
	if _, supported := inputMediaBuilders[media.Media.Kind]; !supported {
		return chat.SentMessage{}, protocol.NewError(protocol.CodeInvalidRequest, "Tipo de arquivo não suportado.")
	}
	run, err := c.currentRun()
	if err != nil {
		return chat.SentMessage{}, err
	}
	peer, err := c.findPeer(ctx, media.ChatID)
	if err != nil {
		return chat.SentMessage{}, err
	}
	file, err := uploader.NewUploader(run.client.API()).FromBytes(ctx, media.Media.FileName, media.Data)
	if err != nil {
		return chat.SentMessage{}, fmt.Errorf("erro ao subir arquivo para o Telegram: %w", err)
	}
	request, err := buildSendMediaRequest(peer, media, file)
	if err != nil {
		return chat.SentMessage{}, err
	}
	result, err := run.client.API().MessagesSendMedia(ctx, request)
	if err != nil {
		return chat.SentMessage{}, fmt.Errorf("erro ao enviar arquivo pelo Telegram: %w", err)
	}
	return c.buildSent(peer, result)
}

func (c *gotdClient) buildSent(peer peerRecord, result tg.UpdatesClass) (chat.SentMessage, error) {
	id, date, found := extractSent(result)
	if !found {
		return chat.SentMessage{}, fmt.Errorf("resposta de envio do Telegram sem id: %T", result)
	}
	return chat.SentMessage{
		ID:        strconv.Itoa(id),
		Timestamp: resolveTimestamp(date),
		SenderID:  c.selfID(),
		ChatKind:  peer.Kind,
	}, nil
}

func (c *gotdClient) DownloadMedia(ctx context.Context, msg domain.Message, dst io.Writer) error {
	run, err := c.currentRun()
	if err != nil {
		return err
	}
	peer, err := c.findPeer(ctx, msg.ChatID)
	if err != nil {
		return err
	}
	media, err := fetchMessageMedia(ctx, run.client.API(), peer, parseMessageID(msg.ID))
	if err != nil {
		return err
	}
	location, found := fileLocationOf(media)
	if !found {
		return fmt.Errorf("mensagem %s: %w", msg.ID, chat.ErrMediaUnavailable)
	}
	if _, err := downloader.NewDownloader().Download(run.client.API(), location).Stream(ctx, dst); err != nil {
		return fmt.Errorf("erro ao baixar arquivo do Telegram: %w", err)
	}
	return nil
}

func (c *gotdClient) FetchAvatar(ctx context.Context, chatID string) ([]byte, error) {
	run, err := c.currentRun()
	if err != nil {
		return nil, err
	}
	peer, err := c.findPeer(ctx, chatID)
	if err != nil {
		return nil, err
	}
	location, found := buildAvatarLocation(peer)
	if !found {
		return nil, nil
	}
	var photo bytes.Buffer
	if _, err := downloader.NewDownloader().Download(run.client.API(), location).Stream(ctx, &photo); err != nil {
		return nil, fmt.Errorf("erro ao baixar foto de %s: %w", chatID, err)
	}
	return photo.Bytes(), nil
}
