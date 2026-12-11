package history

import (
	"database/sql"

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
}

func (r *messageRow) targets() []any {
	return []any{
		&r.id, &r.chatID, &r.senderID, &r.senderName, &r.fromMe, &r.timestamp, &r.text,
		&r.replyToID, &r.replyToText, &r.mediaKind, &r.mediaMime, &r.mediaFileNm, &r.mediaSize,
		&r.mediaDuration, &r.mediaWidth, &r.mediaHeight, &r.mediaThumb, &r.mediaPath, &r.mediaCapt,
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
	}
}

func nullable(value string) sql.NullString {
	return sql.NullString{String: value, Valid: value != ""}
}

func nullableInt(value int64) sql.NullInt64 {
	return sql.NullInt64{Int64: value, Valid: value != 0}
}
