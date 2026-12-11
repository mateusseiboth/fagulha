package chat

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/files"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

// maxSendBytes keeps a whole file in memory during the upload; both networks accept this size.
const maxSendBytes = 100 << 20

// PathResult answers media.download.
type PathResult struct {
	Path string `json:"path"`
}

// AvatarResult answers avatar; an empty path means the chat has no photo.
type AvatarResult struct {
	Path string `json:"path,omitempty"`
}

type sendMediaParams struct {
	ChatID    string           `json:"chatId"`
	Path      string           `json:"path"`
	Kind      domain.MediaKind `json:"kind"`
	Mime      string           `json:"mime"`
	FileName  string           `json:"fileName"`
	Caption   string           `json:"caption"`
	ReplyToID string           `json:"replyToId"`
}

type avatarParams struct {
	ChatID string `json:"chatId"`
}

func (h *messagingHandler) handleSendMedia(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[sendMediaParams](raw)
	if err != nil {
		return nil, err
	}
	if err := h.RequireConnected(); err != nil {
		return nil, err
	}
	outgoing, err := h.buildOutgoingMedia(ctx, params)
	if err != nil {
		return nil, err
	}
	sent, err := h.Messenger.SendMedia(ctx, outgoing)
	if err != nil {
		return nil, provider.Fail("Arquivo não enviado. Tente de novo.", err)
	}
	msg := h.buildSentMedia(params, outgoing, sent)
	if err := h.Service.RecordSent(ctx, buildChatInfo(params.ChatID, sent), msg); err != nil {
		return nil, err
	}
	return msg, nil
}

func (h *messagingHandler) buildOutgoingMedia(ctx context.Context, params sendMediaParams) (OutgoingMedia, error) {
	prepare, sendable := mediaPreparers[params.Kind]
	if params.ChatID == "" || params.Path == "" {
		return OutgoingMedia{}, protocol.NewError(protocol.CodeInvalidRequest, "Escolha a conversa e o arquivo.")
	}
	if !sendable {
		return OutgoingMedia{}, protocol.NewError(protocol.CodeInvalidRequest, "Tipo de arquivo não suportado.")
	}
	data, err := readSendable(params.Path)
	if err != nil {
		return OutgoingMedia{}, err
	}
	replyTo, err := h.findReply(ctx, params.ChatID, params.ReplyToID)
	if err != nil {
		return OutgoingMedia{}, err
	}
	outgoing := OutgoingMedia{ChatID: params.ChatID, Data: data, ReplyTo: replyTo, Media: buildOutgoingInfo(params)}
	if err := prepare(&outgoing); err != nil {
		return OutgoingMedia{}, err
	}
	outgoing.Media.Size = int64(len(outgoing.Data))
	return outgoing, nil
}

func buildOutgoingInfo(params sendMediaParams) domain.Media {
	fileName := params.FileName
	if fileName == "" {
		fileName = filepath.Base(params.Path)
	}
	return domain.Media{Kind: params.Kind, Mime: params.Mime, FileName: fileName, Caption: params.Caption}
}

func readSendable(path string) ([]byte, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", fileNotFound(), err)
	}
	if info.IsDir() {
		return nil, fileNotFound()
	}
	if info.Size() > maxSendBytes {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Arquivo grande demais. O limite é 100 MB.")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeInvalidRequest, "Não foi possível ler o arquivo. Escolha de novo."), err)
	}
	return data, nil
}

func fileNotFound() *protocol.Error {
	return protocol.NewError(protocol.CodeInvalidRequest, "Arquivo não encontrado. Escolha de novo.")
}

func (h *messagingHandler) buildSentMedia(params sendMediaParams, outgoing OutgoingMedia, sent SentMessage) domain.Message {
	media := outgoing.Media
	media.Thumbnail = encodeThumbnail(outgoing.Thumbnail)
	media.Path = h.keepSentCopy(params, outgoing, sent.ID)
	return domain.Message{
		ID:         sent.ID,
		ChatID:     params.ChatID,
		SenderID:   sent.SenderID,
		SenderName: h.AccountName(),
		FromMe:     true,
		Timestamp:  sent.Timestamp,
		ReplyTo:    buildReplyTo(outgoing.ReplyTo),
		Media:      &media,
		Status:     domain.StatusSent,
	}
}

func encodeThumbnail(thumbnail []byte) string {
	if len(thumbnail) == 0 {
		return ""
	}
	return base64.StdEncoding.EncodeToString(thumbnail)
}

// keepSentCopy stores what was sent (the converted sticker, not the original) next to the downloads,
// so the history does not depend on the file the user picked. On failure the original path is used.
func (h *messagingHandler) keepSentCopy(params sendMediaParams, outgoing OutgoingMedia, messageID string) string {
	path := h.Service.Layout().MediaPath(params.ChatID, messageID, files.BuildFileName(outgoing.Media))
	err := files.WriteFile(path, func(w io.Writer) error {
		_, err := w.Write(outgoing.Data)
		return err
	})
	if err != nil {
		log.Printf("[ERROR] erro ao guardar cópia do arquivo enviado: %v", err)
		return params.Path
	}
	return path
}

func (h *messagingHandler) handleDownload(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[messageRefParams](raw)
	if err != nil {
		return nil, err
	}
	msg, err := h.Service.FindMessage(ctx, params.ChatID, params.MessageID)
	if err != nil {
		return nil, err
	}
	if msg.Media == nil {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Esta mensagem não tem arquivo.")
	}
	if isFile(msg.Media.Path) {
		return PathResult{Path: msg.Media.Path}, nil
	}
	if err := h.RequireConnected(); err != nil {
		return nil, err
	}
	return h.download(ctx, msg)
}

func (h *messagingHandler) download(ctx context.Context, msg domain.Message) (PathResult, error) {
	path := h.Service.Layout().MediaPath(msg.ChatID, msg.ID, files.BuildFileName(*msg.Media))
	err := files.WriteFile(path, func(w io.Writer) error { return h.Messenger.DownloadMedia(ctx, msg, w) })
	if errors.Is(err, ErrMediaUnavailable) {
		return PathResult{}, fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeNotFound, "Arquivo indisponível. Peça para enviarem de novo."), err)
	}
	if err != nil {
		return PathResult{}, provider.Fail("Não foi possível baixar o arquivo. Tente de novo.", err)
	}
	if err := h.Service.SetMediaPath(ctx, msg.ChatID, msg.ID, path); err != nil {
		return PathResult{}, err
	}
	return PathResult{Path: path}, nil
}

func isFile(path string) bool {
	if path == "" {
		return false
	}
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// handleAvatar never fails because of the network: a missing photo is not worth an error on screen,
// so offline or on failure it answers with what the cache has.
func (h *messagingHandler) handleAvatar(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[avatarParams](raw)
	if err != nil {
		return nil, err
	}
	if params.ChatID == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Escolha a conversa.")
	}
	avatars := h.Service.Avatars()
	if avatars.IsFresh(params.ChatID) || !h.isConnected() {
		return AvatarResult{Path: avatars.Find(params.ChatID)}, nil
	}
	return h.refreshAvatar(ctx, params.ChatID), nil
}

func (h *messagingHandler) isConnected() bool {
	return h.RequireConnected() == nil
}

func (h *messagingHandler) refreshAvatar(ctx context.Context, chatID string) AvatarResult {
	avatars := h.Service.Avatars()
	data, err := h.Messenger.FetchAvatar(ctx, chatID)
	if err != nil {
		log.Printf("[SERVICE] erro ao baixar foto de %s: %v", chatID, err)
		return AvatarResult{Path: avatars.Find(chatID)}
	}
	path, err := avatars.Save(chatID, data)
	if err != nil {
		log.Printf("[ERROR] erro ao salvar foto de %s: %v", chatID, err)
		return AvatarResult{Path: avatars.Find(chatID)}
	}
	h.Service.NotifyChat(ctx, chatID)
	return AvatarResult{Path: path}
}
