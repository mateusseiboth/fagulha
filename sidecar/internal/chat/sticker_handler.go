package chat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/files"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

// StickerSource is the network side of the stickers of the account; each provider client implements it.
type StickerSource interface {
	// ListStickers returns favorites, then recent ones, then installed sets.
	ListStickers(ctx context.Context) ([]domain.StickerItem, error)
	// DownloadSticker writes the file of a listed sticker; ErrStickerNotFound when it is not listed.
	DownloadSticker(ctx context.Context, id string, dst io.Writer) (domain.StickerItem, error)
	// SendSticker sends a listed sticker reusing the file already on the server, without upload.
	SendSticker(ctx context.Context, sticker OutgoingSticker) (SentMessage, domain.Media, error)
}

// OutgoingSticker is a listed sticker on its way to a chat.
type OutgoingSticker struct {
	ChatID  string
	ID      string
	ReplyTo *domain.Message
}

// ErrStickerNotFound means the id is not among the stickers of the account anymore.
var ErrStickerNotFound = errors.New("figurinha não encontrada")

// StickerConfig binds the shared sticker handlers to one provider. RequireListable tells whether the
// list needs the connection (Telegram reads it from the server, WhatsApp from local data).
type StickerConfig struct {
	Service          *ChatService
	Source           StickerSource
	RequireConnected func() error
	RequireListable  func() error
	AccountName      func() string
}

type stickerIDParams struct {
	ID string `json:"id"`
}

type sendStickerParams struct {
	ChatID    string `json:"chatId"`
	ID        string `json:"id"`
	ReplyToID string `json:"replyToId"`
}

type stickerHandler struct {
	StickerConfig
}

func NewStickerHandlers(cfg StickerConfig) provider.HandlerMap {
	h := &stickerHandler{StickerConfig: cfg}
	return provider.HandlerMap{
		"stickers.list":     h.handleList,
		"stickers.download": h.handleDownload,
		"stickers.send":     h.handleSend,
	}
}

func (h *stickerHandler) handleList(ctx context.Context, _ json.RawMessage) (any, error) {
	if err := h.RequireListable(); err != nil {
		return nil, err
	}
	stickers, err := h.Source.ListStickers(ctx)
	if err != nil {
		return nil, provider.Fail("Não foi possível carregar as figurinhas. Tente de novo.", err)
	}
	for i := range stickers {
		stickers[i].Path = h.findDownloaded(stickers[i])
	}
	return stickers, nil
}

// findDownloaded prefers the copy in the stickers folder and keeps a path the source already knew.
func (h *stickerHandler) findDownloaded(sticker domain.StickerItem) string {
	path := h.Service.Layout().StickerPath(sticker.ID, sticker.Mime)
	if isFile(path) {
		return path
	}
	if isFile(sticker.Path) {
		return sticker.Path
	}
	return ""
}

func (h *stickerHandler) handleDownload(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[stickerIDParams](raw)
	if err != nil {
		return nil, err
	}
	if params.ID == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Escolha a figurinha.")
	}
	if err := h.RequireConnected(); err != nil {
		return nil, err
	}
	return h.download(ctx, params.ID)
}

// download writes to a temporary name first: the extension depends on the mime the source answers.
func (h *stickerHandler) download(ctx context.Context, id string) (PathResult, error) {
	var sticker domain.StickerItem
	temp := h.Service.Layout().StickerPath(id, "")
	err := files.WriteFile(temp, func(w io.Writer) error {
		found, err := h.Source.DownloadSticker(ctx, id, w)
		sticker = found
		return err
	})
	if err != nil {
		return PathResult{}, translateStickerError(err, "Não foi possível baixar a figurinha. Tente de novo.")
	}
	path := h.Service.Layout().StickerPath(id, sticker.Mime)
	if err := files.Move(temp, path); err != nil {
		return PathResult{}, provider.Fail("Não foi possível guardar a figurinha. Tente de novo.", err)
	}
	return PathResult{Path: path}, nil
}

func translateStickerError(err error, fallback string) error {
	if errors.Is(err, ErrStickerNotFound) || errors.Is(err, ErrMediaUnavailable) {
		return fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeNotFound, "Figurinha indisponível. Atualize a lista."), err)
	}
	return provider.Fail(fallback, err)
}

func (h *stickerHandler) handleSend(ctx context.Context, raw json.RawMessage) (any, error) {
	params, err := protocol.DecodeParams[sendStickerParams](raw)
	if err != nil {
		return nil, err
	}
	if err := h.RequireConnected(); err != nil {
		return nil, err
	}
	if params.ChatID == "" || params.ID == "" {
		return nil, protocol.NewError(protocol.CodeInvalidRequest, "Escolha a conversa e a figurinha.")
	}
	replyTo, err := findReply(ctx, h.Service, params.ChatID, params.ReplyToID)
	if err != nil {
		return nil, err
	}
	sent, media, err := h.Source.SendSticker(ctx, OutgoingSticker{ChatID: params.ChatID, ID: params.ID, ReplyTo: replyTo})
	if err != nil {
		return nil, translateStickerError(err, "Figurinha não enviada. Tente de novo.")
	}
	media.Path = h.findDownloaded(domain.StickerItem{ID: params.ID, Mime: media.Mime})
	msg := domain.Message{
		ID:         sent.ID,
		ChatID:     params.ChatID,
		SenderID:   sent.SenderID,
		SenderName: h.AccountName(),
		FromMe:     true,
		Timestamp:  sent.Timestamp,
		ReplyTo:    buildReplyTo(replyTo),
		Media:      &media,
		Status:     domain.StatusSent,
	}
	if err := h.Service.RecordSent(ctx, buildChatInfo(params.ChatID, sent), msg); err != nil {
		return nil, err
	}
	return msg, nil
}
