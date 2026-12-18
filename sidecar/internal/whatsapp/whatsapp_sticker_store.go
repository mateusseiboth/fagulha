package whatsapp

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waSyncAction"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
)

const (
	// recentStickerScan is how many sticker messages are read to find the distinct recent ones.
	recentStickerScan = 400
	maxRecentStickers = 60
	sha256Size        = 32
)

// storedSticker is a sticker the account can send again: the media part with url and keys.
type storedSticker struct {
	id      string
	sticker *waE2E.StickerMessage
	path    string
}

// stickerStore keeps the favorite stickers that arrive by app state sync (whatsmeow does not keep
// them) and small flags of this provider. Recent stickers come from the history and the media store.
type stickerStore struct {
	db *sql.DB
}

func newStickerStore(db *sql.DB) *stickerStore {
	return &stickerStore{db: db}
}

func (s *stickerStore) Migrate(ctx context.Context) error {
	const schema = `
CREATE TABLE IF NOT EXISTS fagulha_whatsapp_stickers (
	id         TEXT PRIMARY KEY,
	favorite   INTEGER NOT NULL DEFAULT 0,
	sticker    BLOB NOT NULL,
	updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS fagulha_whatsapp_flags (
	name  TEXT PRIMARY KEY,
	value TEXT NOT NULL DEFAULT ''
);`
	if _, err := s.db.ExecContext(ctx, schema); err != nil {
		return storeError("migrar figurinhas do WhatsApp", err)
	}
	return nil
}

// SaveFavorite records a favorite sticker action; isFavorite false keeps the row, unmarked.
func (s *stickerStore) SaveFavorite(ctx context.Context, index string, action *waSyncAction.StickerAction, at int64) error {
	sha := favoriteSHA(index, action)
	sticker := buildStickerFromAction(action, sha)
	raw, err := proto.Marshal(sticker)
	if err != nil {
		return fmt.Errorf("erro ao serializar figurinha favorita: %w", err)
	}
	const query = `INSERT INTO fagulha_whatsapp_stickers (id, favorite, sticker, updated_at) VALUES (?, ?, ?, ?)
ON CONFLICT (id) DO UPDATE SET favorite = excluded.favorite, sticker = excluded.sticker, updated_at = excluded.updated_at`
	if _, err := s.db.ExecContext(ctx, query, stickerID(sha, index), action.GetIsFavorite(), raw, at); err != nil {
		return storeError("salvar figurinha favorita", err)
	}
	return nil
}

// favoriteSHA: the index of a favorite sticker is the file SHA-256 in base64 (as WhatsApp Web keeps
// it); the image hash is the second guess. Nil when neither decodes to a SHA-256.
func favoriteSHA(index string, action *waSyncAction.StickerAction) []byte {
	for _, candidate := range []string{index, action.GetImageHash()} {
		if sha := decodeSHA(candidate); sha != nil {
			return sha
		}
	}
	return nil
}

var shaDecoders = []func(string) ([]byte, error){
	base64.StdEncoding.DecodeString,
	base64.RawStdEncoding.DecodeString,
	base64.URLEncoding.DecodeString,
	hex.DecodeString,
}

func decodeSHA(raw string) []byte {
	for _, decode := range shaDecoders {
		if sha, err := decode(raw); err == nil && len(sha) == sha256Size {
			return sha
		}
	}
	return nil
}

// stickerID is the file SHA-256 in hex, or the raw index when it is not one.
func stickerID(sha []byte, fallback string) string {
	if sha == nil {
		return fallback
	}
	return hex.EncodeToString(sha)
}

func buildStickerFromAction(action *waSyncAction.StickerAction, sha []byte) *waE2E.StickerMessage {
	return &waE2E.StickerMessage{
		URL:           action.URL,
		DirectPath:    action.DirectPath,
		MediaKey:      action.MediaKey,
		FileEncSHA256: action.FileEncSHA256,
		FileSHA256:    sha,
		Mimetype:      action.Mimetype,
		Height:        action.Height,
		Width:         action.Width,
		FileLength:    action.FileLength,
		IsLottie:      action.IsLottie,
		IsAvatar:      action.IsAvatarSticker,
	}
}

func (s *stickerStore) ListFavorites(ctx context.Context) ([]storedSticker, error) {
	const query = `SELECT id, sticker FROM fagulha_whatsapp_stickers WHERE favorite = 1 ORDER BY updated_at DESC, id`
	rows, err := s.db.QueryContext(ctx, query)
	if err != nil {
		return nil, storeError("listar figurinhas favoritas", err)
	}
	defer func() { _ = rows.Close() }()
	stickers := []storedSticker{}
	for rows.Next() {
		var id string
		var raw []byte
		if err := rows.Scan(&id, &raw); err != nil {
			return nil, storeError("ler figurinha favorita", err)
		}
		if sticker, ok := decodeSticker(raw); ok {
			stickers = append(stickers, storedSticker{id: id, sticker: sticker})
		}
	}
	if err := rows.Err(); err != nil {
		return nil, storeError("percorrer figurinhas favoritas", err)
	}
	return stickers, nil
}

func decodeSticker(raw []byte) (*waE2E.StickerMessage, bool) {
	sticker := &waE2E.StickerMessage{}
	if err := proto.Unmarshal(raw, sticker); err != nil {
		return nil, false
	}
	return sticker, true
}

// ListRecent reads the stickers I sent or received, newest first, once per file.
func (s *stickerStore) ListRecent(ctx context.Context) ([]storedSticker, error) {
	const query = `SELECT w.message, COALESCE(m.media_path, '') FROM fagulha_messages m
JOIN fagulha_whatsapp_media w ON w.chat_id = m.chat_id AND w.message_id = m.id
WHERE m.media_kind = 'sticker' AND m.deleted = 0
ORDER BY m.timestamp DESC, m.seq DESC LIMIT ?`
	rows, err := s.db.QueryContext(ctx, query, recentStickerScan)
	if err != nil {
		return nil, storeError("listar figurinhas recentes", err)
	}
	defer func() { _ = rows.Close() }()
	return collectRecent(rows)
}

func collectRecent(rows *sql.Rows) ([]storedSticker, error) {
	seen := map[string]bool{}
	stickers := []storedSticker{}
	for rows.Next() && len(stickers) < maxRecentStickers {
		var raw []byte
		var path string
		if err := rows.Scan(&raw, &path); err != nil {
			return nil, storeError("ler figurinha recente", err)
		}
		msg := &waE2E.Message{}
		if err := proto.Unmarshal(raw, msg); err != nil || len(msg.GetStickerMessage().GetFileSHA256()) != sha256Size {
			continue
		}
		id := hex.EncodeToString(msg.GetStickerMessage().GetFileSHA256())
		if seen[id] {
			continue
		}
		seen[id] = true
		stickers = append(stickers, storedSticker{id: id, sticker: msg.GetStickerMessage(), path: path})
	}
	if err := rows.Err(); err != nil {
		return nil, storeError("percorrer figurinhas recentes", err)
	}
	return stickers, nil
}

// Find looks for a sticker by id among favorites, then recent ones.
func (s *stickerStore) Find(ctx context.Context, id string) (storedSticker, error) {
	var raw []byte
	err := s.db.QueryRowContext(ctx, `SELECT sticker FROM fagulha_whatsapp_stickers WHERE id = ?`, id).Scan(&raw)
	if err == nil {
		if sticker, ok := decodeSticker(raw); ok {
			return storedSticker{id: id, sticker: sticker}, nil
		}
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return storedSticker{}, storeError("ler figurinha", err)
	}
	return s.findRecent(ctx, id)
}

func (s *stickerStore) findRecent(ctx context.Context, id string) (storedSticker, error) {
	recent, err := s.ListRecent(ctx)
	if err != nil {
		return storedSticker{}, err
	}
	for _, sticker := range recent {
		if sticker.id == id {
			return sticker, nil
		}
	}
	return storedSticker{}, fmt.Errorf("figurinha %s: %w", id, chat.ErrStickerNotFound)
}

func (s *stickerStore) IsFlagSet(ctx context.Context, name string) bool {
	var value string
	err := s.db.QueryRowContext(ctx, `SELECT value FROM fagulha_whatsapp_flags WHERE name = ?`, name).Scan(&value)
	return err == nil
}

func (s *stickerStore) SetFlag(ctx context.Context, name string) error {
	return s.SaveFlag(ctx, name, true)
}

// flagWrites: a flag is set while its row exists.
var flagWrites = map[bool]string{
	true:  `INSERT INTO fagulha_whatsapp_flags (name, value) VALUES (?, '1') ON CONFLICT (name) DO NOTHING`,
	false: `DELETE FROM fagulha_whatsapp_flags WHERE name = ?`,
}

// SaveFlag sets or clears a flag.
func (s *stickerStore) SaveFlag(ctx context.Context, name string, set bool) error {
	if _, err := s.db.ExecContext(ctx, flagWrites[set], name); err != nil {
		return storeError("gravar marca do WhatsApp", err)
	}
	return nil
}

// Clear forgets the favorites and flags of the account that logged out.
func (s *stickerStore) Clear(ctx context.Context) error {
	for _, table := range []string{"fagulha_whatsapp_stickers", "fagulha_whatsapp_flags"} {
		if _, err := s.db.ExecContext(ctx, "DELETE FROM "+table); err != nil {
			return storeError("apagar "+table, err)
		}
	}
	return nil
}
