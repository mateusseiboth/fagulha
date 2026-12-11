package telegram

import (
	"context"
	"fmt"
	"io"
	"log"
	"strconv"

	"github.com/gotd/td/telegram/downloader"
	"github.com/gotd/td/tg"
	"github.com/gotd/td/tgerr"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

const staticStickerMime = "image/webp"

// stickerCache keeps the last list read from Telegram, with the documents needed to download and send;
// a sticker update from the server drops it.
type stickerCache struct {
	loaded bool
	items  []domain.StickerItem
	docs   map[string]*tg.Document
}

// stickerCollection gathers the list once per id: a favorite is not repeated as recent or in its set.
type stickerCollection struct {
	items []domain.StickerItem
	docs  map[string]*tg.Document
}

func (s *stickerCollection) add(documents []tg.DocumentClass, group domain.StickerGroup, setTitle string) {
	for _, documentClass := range documents {
		doc, ok := documentClass.(*tg.Document)
		if !ok {
			continue
		}
		id := strconv.FormatInt(doc.ID, 10)
		if _, seen := s.docs[id]; seen {
			continue
		}
		s.docs[id] = doc
		s.items = append(s.items, buildStickerItem(doc, group, setTitle))
	}
}

func buildStickerItem(doc *tg.Document, group domain.StickerGroup, setTitle string) domain.StickerItem {
	size := &domain.Media{}
	for _, attribute := range doc.Attributes {
		if read, known := attributeReaders[attribute.TypeID()]; known {
			read(attribute, size)
		}
	}
	return domain.StickerItem{
		ID:       strconv.FormatInt(doc.ID, 10),
		Group:    group,
		SetTitle: setTitle,
		Mime:     doc.MimeType,
		Animated: doc.MimeType != staticStickerMime,
		Width:    size.Width,
		Height:   size.Height,
	}
}

// stickerLoaders run in the order of the list: favorites, recent, installed sets.
var stickerLoaders = []func(ctx context.Context, api *tg.Client, collection *stickerCollection) error{
	loadFavedStickers,
	loadRecentStickers,
	loadStickerSets,
}

func loadFavedStickers(ctx context.Context, api *tg.Client, collection *stickerCollection) error {
	result, err := api.MessagesGetFavedStickers(ctx, 0)
	if err != nil {
		return fmt.Errorf("erro ao ler figurinhas favoritas do Telegram: %w", err)
	}
	if faved, ok := result.(*tg.MessagesFavedStickers); ok {
		collection.add(faved.Stickers, domain.StickerGroupFavorite, "")
	}
	return nil
}

func loadRecentStickers(ctx context.Context, api *tg.Client, collection *stickerCollection) error {
	result, err := api.MessagesGetRecentStickers(ctx, &tg.MessagesGetRecentStickersRequest{})
	if err != nil {
		return fmt.Errorf("erro ao ler figurinhas recentes do Telegram: %w", err)
	}
	if recent, ok := result.(*tg.MessagesRecentStickers); ok {
		collection.add(recent.Stickers, domain.StickerGroupRecent, "")
	}
	return nil
}

// loadStickerSets reads every installed set; one set that fails is left out instead of the whole list.
func loadStickerSets(ctx context.Context, api *tg.Client, collection *stickerCollection) error {
	result, err := api.MessagesGetAllStickers(ctx, 0)
	if err != nil {
		return fmt.Errorf("erro ao ler pacotes de figurinhas do Telegram: %w", err)
	}
	all, ok := result.(*tg.MessagesAllStickers)
	if !ok {
		return nil
	}
	for _, set := range all.Sets {
		if err := loadStickerSet(ctx, api, set, collection); err != nil {
			log.Printf("[SERVICE] pacote de figurinhas %q fora da lista: %v", set.Title, err)
		}
	}
	return nil
}

func loadStickerSet(ctx context.Context, api *tg.Client, set tg.StickerSet, collection *stickerCollection) error {
	if set.Archived {
		return nil
	}
	result, err := api.MessagesGetStickerSet(ctx, &tg.MessagesGetStickerSetRequest{
		Stickerset: &tg.InputStickerSetID{ID: set.ID, AccessHash: set.AccessHash},
	})
	if err != nil {
		return err
	}
	if full, ok := result.(*tg.MessagesStickerSet); ok {
		collection.add(full.Documents, domain.StickerGroupSet, set.Title)
	}
	return nil
}

func (c *gotdClient) ListStickers(ctx context.Context) ([]domain.StickerItem, error) {
	if cache, loaded := c.cachedStickers(); loaded {
		return cache.items, nil
	}
	cache, err := c.loadStickers(ctx)
	if err != nil {
		return nil, err
	}
	return cache.items, nil
}

func (c *gotdClient) loadStickers(ctx context.Context) (stickerCache, error) {
	run, err := c.currentRun()
	if err != nil {
		return stickerCache{}, err
	}
	collection := &stickerCollection{items: []domain.StickerItem{}, docs: map[string]*tg.Document{}}
	for _, load := range stickerLoaders {
		if err := load(ctx, run.client.API(), collection); err != nil {
			return stickerCache{}, err
		}
	}
	cache := stickerCache{loaded: true, items: collection.items, docs: collection.docs}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.stickers = cache
	return cache, nil
}

// cachedStickers returns a copy of the items, so the caller may fill paths without touching the cache.
func (c *gotdClient) cachedStickers() (stickerCache, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	cache := c.stickers
	cache.items = append([]domain.StickerItem(nil), cache.items...)
	return cache, cache.loaded
}

func (c *gotdClient) forgetStickers() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.stickers = stickerCache{}
}

// findSticker reads the document of a listed sticker; fresh asks the server again, for an expired
// file reference.
func (c *gotdClient) findSticker(ctx context.Context, id string, fresh bool) (*tg.Document, error) {
	cache, loaded := c.cachedStickers()
	if !loaded || fresh {
		reloaded, err := c.loadStickers(ctx)
		if err != nil {
			return nil, err
		}
		cache = reloaded
	}
	doc, found := cache.docs[id]
	if !found {
		return nil, fmt.Errorf("figurinha %s: %w", id, chat.ErrStickerNotFound)
	}
	return doc, nil
}

// withSticker runs action on the document and, once, again with a fresh copy when the file reference
// expired.
func (c *gotdClient) withSticker(ctx context.Context, id string, action func(*tg.Document) error) (*tg.Document, error) {
	doc, err := c.findSticker(ctx, id, false)
	if err != nil {
		return nil, err
	}
	err = action(doc)
	if !tgerr.Is(err, "FILE_REFERENCE_EXPIRED", "FILE_REFERENCE_INVALID") {
		return doc, err
	}
	if doc, err = c.findSticker(ctx, id, true); err != nil {
		return nil, err
	}
	return doc, action(doc)
}

func (c *gotdClient) DownloadSticker(ctx context.Context, id string, dst io.Writer) (domain.StickerItem, error) {
	run, err := c.currentRun()
	if err != nil {
		return domain.StickerItem{}, err
	}
	doc, err := c.withSticker(ctx, id, func(doc *tg.Document) error {
		location := &tg.InputDocumentFileLocation{ID: doc.ID, AccessHash: doc.AccessHash, FileReference: doc.FileReference}
		_, err := downloader.NewDownloader().Download(run.client.API(), location).Stream(ctx, dst)
		return err
	})
	if err != nil {
		return domain.StickerItem{}, fmt.Errorf("erro ao baixar figurinha do Telegram: %w", err)
	}
	return buildStickerItem(doc, domain.StickerGroupRecent, ""), nil
}

// SendSticker sends the document itself: Telegram already has the file, nothing is uploaded.
func (c *gotdClient) SendSticker(ctx context.Context, out chat.OutgoingSticker) (chat.SentMessage, domain.Media, error) {
	call, err := c.preparePeer(ctx, out.ChatID)
	if err != nil {
		return chat.SentMessage{}, domain.Media{}, err
	}
	var result tg.UpdatesClass
	doc, err := c.withSticker(ctx, out.ID, func(doc *tg.Document) error {
		request, err := buildStickerRequest(call, doc, out.ReplyTo)
		if err != nil {
			return err
		}
		result, err = call.api.MessagesSendMedia(ctx, request)
		return err
	})
	if err != nil {
		return chat.SentMessage{}, domain.Media{}, fmt.Errorf("erro ao enviar figurinha pelo Telegram: %w", err)
	}
	sent, err := c.buildSent(call.peer, result)
	if err != nil {
		return chat.SentMessage{}, domain.Media{}, err
	}
	return sent, buildStickerMedia(doc), nil
}

func buildStickerRequest(call peerCall, doc *tg.Document, replyTo *domain.Message) (*tg.MessagesSendMediaRequest, error) {
	randomID, err := buildRandomID()
	if err != nil {
		return nil, err
	}
	request := &tg.MessagesSendMediaRequest{
		Peer:     call.input,
		Media:    &tg.InputMediaDocument{ID: &tg.InputDocument{ID: doc.ID, AccessHash: doc.AccessHash, FileReference: doc.FileReference}},
		RandomID: randomID,
	}
	if replyTo != nil {
		request.SetReplyTo(&tg.InputReplyToMessage{ReplyToMsgID: parseMessageID(replyTo.ID)})
	}
	return request, nil
}

func buildStickerMedia(doc *tg.Document) domain.Media {
	item := buildStickerItem(doc, domain.StickerGroupRecent, "")
	return domain.Media{Kind: domain.MediaKindSticker, Mime: doc.MimeType, Size: doc.Size, Width: item.Width, Height: item.Height}
}

func (c *gotdClient) registerStickerHandlers() {
	c.dispatcher.OnStickerSets(func(context.Context, tg.Entities, *tg.UpdateStickerSets) error {
		return c.onStickersChanged()
	})
	c.dispatcher.OnStickerSetsOrder(func(context.Context, tg.Entities, *tg.UpdateStickerSetsOrder) error {
		return c.onStickersChanged()
	})
	c.dispatcher.OnNewStickerSet(func(context.Context, tg.Entities, *tg.UpdateNewStickerSet) error {
		return c.onStickersChanged()
	})
	c.dispatcher.OnRecentStickers(func(context.Context, tg.Entities, *tg.UpdateRecentStickers) error {
		return c.onStickersChanged()
	})
	c.dispatcher.OnFavedStickers(func(context.Context, tg.Entities, *tg.UpdateFavedStickers) error {
		return c.onStickersChanged()
	})
}

func (c *gotdClient) onStickersChanged() error {
	c.forgetStickers()
	c.currentListener().OnStickersChanged()
	return nil
}
