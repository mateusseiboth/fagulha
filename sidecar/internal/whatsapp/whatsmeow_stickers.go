package whatsapp

import (
	"context"
	"fmt"
	"io"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

const defaultStickerMime = "image/webp"

// ListStickers: favorites from the app state sync, then the stickers of the local history that are
// not favorites already, so every id shows once.
func (c *whatsmeowClient) ListStickers(ctx context.Context) ([]domain.StickerItem, error) {
	favorites, err := c.stickers.ListFavorites(ctx)
	if err != nil {
		return nil, err
	}
	recent, err := c.stickers.ListRecent(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]domain.StickerItem, 0, len(favorites)+len(recent))
	seen := map[string]bool{}
	items = appendStickers(items, seen, favorites, domain.StickerGroupFavorite)
	return appendStickers(items, seen, recent, domain.StickerGroupRecent), nil
}

func appendStickers(items []domain.StickerItem, seen map[string]bool, stored []storedSticker, group domain.StickerGroup) []domain.StickerItem {
	for _, sticker := range stored {
		if seen[sticker.id] {
			continue
		}
		seen[sticker.id] = true
		items = append(items, buildStickerItem(sticker, group))
	}
	return items
}

func buildStickerItem(stored storedSticker, group domain.StickerGroup) domain.StickerItem {
	sticker := stored.sticker
	return domain.StickerItem{
		ID:       stored.id,
		Group:    group,
		Mime:     firstNonEmpty(sticker.GetMimetype(), defaultStickerMime),
		Animated: sticker.GetIsAnimated() || sticker.GetIsLottie(),
		Width:    int(sticker.GetWidth()),
		Height:   int(sticker.GetHeight()),
		Path:     stored.path,
	}
}

func (c *whatsmeowClient) DownloadSticker(ctx context.Context, id string, dst io.Writer) (domain.StickerItem, error) {
	stored, err := c.stickers.Find(ctx, id)
	if err != nil {
		return domain.StickerItem{}, err
	}
	data, err := c.current().Download(ctx, stored.sticker)
	if err != nil {
		return domain.StickerItem{}, wrapDownload(err)
	}
	if _, err := dst.Write(data); err != nil {
		return domain.StickerItem{}, fmt.Errorf("erro ao gravar figurinha: %w", err)
	}
	return buildStickerItem(stored, domain.StickerGroupRecent), nil
}

// SendSticker points the new message to the file already on the WhatsApp servers: no upload.
func (c *whatsmeowClient) SendSticker(ctx context.Context, out chat.OutgoingSticker) (chat.SentMessage, domain.Media, error) {
	jid, err := parseConversationJID(out.ChatID)
	if err != nil {
		return chat.SentMessage{}, domain.Media{}, err
	}
	stored, err := c.stickers.Find(ctx, out.ID)
	if err != nil {
		return chat.SentMessage{}, domain.Media{}, err
	}
	sticker := proto.CloneOf(stored.sticker)
	sticker.ContextInfo = buildReplyContext(out.ReplyTo)
	msg := &waE2E.Message{StickerMessage: sticker}
	resp, err := c.current().SendMessage(ctx, jid, msg)
	if err != nil {
		return chat.SentMessage{}, domain.Media{}, fmt.Errorf("erro ao enviar figurinha pelo WhatsApp: %w", err)
	}
	if err := c.media.Save(ctx, out.ChatID, resp.ID, msg); err != nil {
		return chat.SentMessage{}, domain.Media{}, err
	}
	c.currentListener().OnStickersChanged()
	return c.buildSentTo(jid, resp.ID, resp.Timestamp.UnixMilli()), *readSticker(msg), nil
}

func (c *whatsmeowClient) buildSentTo(jid types.JID, id string, timestamp int64) chat.SentMessage {
	return chat.SentMessage{ID: id, Timestamp: timestamp, SenderID: c.ownID(), ChatKind: chatKindOf(jid)}
}
