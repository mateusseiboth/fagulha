package history

import (
	"database/sql"
	"encoding/json"
	"log"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// messageRow scans messageColumns. Every field is nullable because the same columns come from a
// LEFT JOIN when listing chats.
type messageRow struct {
	id, chatID, senderID, senderName  sql.NullString
	fromMe                            sql.NullBool
	timestamp                         sql.NullInt64
	text, replyToID, replyToText      sql.NullString
	mediaKind, mediaMime, mediaFileNm sql.NullString
	mediaSize, mediaDuration          sql.NullInt64
	mediaWidth, mediaHeight           sql.NullInt64
	mediaThumb, mediaPath, mediaCapt  sql.NullString
	status, reactions                 sql.NullString
	edited, deleted, forwarded        sql.NullBool
}

func (r *messageRow) targets() []any {
	return []any{
		&r.id, &r.chatID, &r.senderID, &r.senderName, &r.fromMe, &r.timestamp, &r.text,
		&r.replyToID, &r.replyToText, &r.mediaKind, &r.mediaMime, &r.mediaFileNm, &r.mediaSize,
		&r.mediaDuration, &r.mediaWidth, &r.mediaHeight, &r.mediaThumb, &r.mediaPath, &r.mediaCapt,
		&r.status, &r.reactions, &r.edited, &r.deleted, &r.forwarded,
	}
}

func (r *messageRow) toMessage() domain.Message {
	return domain.Message{
		ID:         r.id.String,
		ChatID:     r.chatID.String,
		SenderID:   r.senderID.String,
		SenderName: r.senderName.String,
		FromMe:     r.fromMe.Bool,
		Timestamp:  r.timestamp.Int64,
		Text:       r.text.String,
		ReplyTo:    r.buildReplyTo(),
		Media:      r.buildMedia(),
		Status:     domain.MessageStatus(r.status.String),
		Reactions:  parseReactions(r.reactions.String),
		Edited:     r.edited.Bool,
		Deleted:    r.deleted.Bool,
		Forwarded:  r.forwarded.Bool,
	}
}

// toOptionalMessage is nil when the LEFT JOIN found no message.
func (r *messageRow) toOptionalMessage() *domain.Message {
	if !r.id.Valid {
		return nil
	}
	msg := r.toMessage()
	return &msg
}

func (r *messageRow) buildReplyTo() *domain.ReplyTo {
	if r.replyToID.String == "" {
		return nil
	}
	return &domain.ReplyTo{ID: r.replyToID.String, Text: r.replyToText.String}
}

func (r *messageRow) buildMedia() *domain.Media {
	if r.mediaKind.String == "" {
		return nil
	}
	return &domain.Media{
		Kind:            domain.MediaKind(r.mediaKind.String),
		Mime:            r.mediaMime.String,
		FileName:        r.mediaFileNm.String,
		Size:            r.mediaSize.Int64,
		DurationSeconds: int(r.mediaDuration.Int64),
		Width:           int(r.mediaWidth.Int64),
		Height:          int(r.mediaHeight.Int64),
		Thumbnail:       r.mediaThumb.String,
		Path:            r.mediaPath.String,
		Caption:         r.mediaCapt.String,
	}
}

// parseReactions reads the JSON column; a damaged value shows no reactions instead of failing the page.
func parseReactions(raw string) []domain.Reaction {
	if raw == "" {
		return nil
	}
	var reactions []domain.Reaction
	if err := json.Unmarshal([]byte(raw), &reactions); err != nil {
		log.Printf("[STORE] reações ilegíveis ignoradas: %v", err)
		return nil
	}
	return reactions
}

func formatReactions(reactions []domain.Reaction) sql.NullString {
	if len(reactions) == 0 {
		return sql.NullString{}
	}
	raw, err := json.Marshal(reactions)
	if err != nil {
		log.Printf("[STORE] reações não gravadas: %v", err)
		return sql.NullString{}
	}
	return sql.NullString{String: string(raw), Valid: true}
}

// buildMessageArgs follows the column order of the insert: chat_id and id first, so ?1 and ?2 also
// address the row in an update.
func buildMessageArgs(m domain.Message) []any {
	reply := m.ReplyTo
	if reply == nil {
		reply = &domain.ReplyTo{}
	}
	media := m.Media
	if media == nil {
		media = &domain.Media{}
	}
	return []any{
		m.ChatID, m.ID, m.SenderID, m.SenderName, m.FromMe, m.Timestamp, nullable(m.Text),
		nullable(reply.ID), nullable(reply.Text),
		nullable(string(media.Kind)), nullable(media.Mime), nullable(media.FileName),
		nullableInt(media.Size), nullableInt(int64(media.DurationSeconds)),
		nullableInt(int64(media.Width)), nullableInt(int64(media.Height)),
		nullable(media.Thumbnail), nullable(media.Path), nullable(media.Caption),
		nullable(string(m.Status)), formatReactions(m.Reactions), m.Edited, m.Deleted, m.Forwarded,
	}
}

func nullable(value string) sql.NullString {
	return sql.NullString{String: value, Valid: value != ""}
}

func nullableInt(value int64) sql.NullInt64 {
	return sql.NullInt64{Int64: value, Valid: value != 0}
}
