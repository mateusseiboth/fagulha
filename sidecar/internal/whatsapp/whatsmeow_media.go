package whatsapp

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/types"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

const (
	downloadTimeout = 60 * time.Second
	maxAvatarBytes  = 10 << 20
)

// noPictureErrors mean "no photo to show": never set, or hidden by the privacy settings.
var noPictureErrors = []error{whatsmeow.ErrProfilePictureNotSet, whatsmeow.ErrProfilePictureUnauthorized}

// goneMediaErrors mean the file left the WhatsApp servers or the message never had a link.
var goneMediaErrors = []error{
	whatsmeow.ErrMediaDownloadFailedWith403,
	whatsmeow.ErrMediaDownloadFailedWith404,
	whatsmeow.ErrMediaDownloadFailedWith410,
	whatsmeow.ErrNoURLPresent,
	errNoMediaSource,
}

func isAnyOf(err error, targets []error) bool {
	for _, target := range targets {
		if errors.Is(err, target) {
			return true
		}
	}
	return false
}

func (c *whatsmeowClient) FetchAvatar(ctx context.Context, chatID string) ([]byte, error) {
	jid, err := parseChatJID(chatID)
	if err != nil {
		return nil, err
	}
	info, err := c.current().GetProfilePictureInfo(ctx, jid, &whatsmeow.GetProfilePictureParams{})
	if isAnyOf(err, noPictureErrors) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("erro ao consultar foto de %s: %w", chatID, err)
	}
	if info == nil || info.URL == "" {
		return nil, nil
	}
	return c.fetchURL(ctx, info.URL)
}

func (c *whatsmeowClient) fetchURL(ctx context.Context, url string) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		return nil, fmt.Errorf("erro ao preparar download da foto: %w", err)
	}
	response, err := c.downloads.Do(request)
	if err != nil {
		return nil, fmt.Errorf("erro ao baixar foto: %w", err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("erro ao baixar foto: status %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxAvatarBytes))
	if err != nil {
		return nil, fmt.Errorf("erro ao ler foto: %w", err)
	}
	return data, nil
}

func (c *whatsmeowClient) DownloadMedia(ctx context.Context, msg domain.Message, dst io.Writer) error {
	source, err := c.media.Find(ctx, msg.ChatID, msg.ID)
	if err != nil {
		return wrapDownload(err)
	}
	part, found := downloadableOf(source)
	if !found {
		return fmt.Errorf("mensagem %s: %w", msg.ID, chat.ErrMediaUnavailable)
	}
	data, err := c.current().Download(ctx, part)
	if err != nil {
		return wrapDownload(err)
	}
	if _, err := dst.Write(data); err != nil {
		return fmt.Errorf("erro ao gravar arquivo baixado: %w", err)
	}
	return nil
}

func wrapDownload(err error) error {
	if isAnyOf(err, goneMediaErrors) {
		return fmt.Errorf("%w: %w", chat.ErrMediaUnavailable, err)
	}
	return fmt.Errorf("erro ao baixar arquivo do WhatsApp: %w", err)
}

// SendMedia uploads the file with the keys of its kind and sends the message that points to it.
// Channels need a different, unencrypted upload, not supported here.
func (c *whatsmeowClient) SendMedia(ctx context.Context, media chat.OutgoingMedia) (chat.SentMessage, error) {
	chatJID, err := parseChatJID(media.ChatID)
	if err != nil {
		return chat.SentMessage{}, err
	}
	sender, supported := mediaSenders[media.Media.Kind]
	if !supported || chatJID.Server == types.NewsletterServer {
		return chat.SentMessage{}, protocol.NewError(protocol.CodeInvalidRequest, "Não é possível enviar este arquivo para esta conversa.")
	}
	uploaded, err := c.current().Upload(ctx, media.Data, sender.uploadType)
	if err != nil {
		return chat.SentMessage{}, fmt.Errorf("erro ao subir arquivo para o WhatsApp: %w", err)
	}
	msg := buildMediaMessage(media, uploaded)
	resp, err := c.current().SendMessage(ctx, chatJID, msg)
	if err != nil {
		return chat.SentMessage{}, fmt.Errorf("erro ao enviar arquivo pelo WhatsApp: %w", err)
	}
	if err := c.media.Save(ctx, media.ChatID, resp.ID, msg); err != nil {
		return chat.SentMessage{}, err
	}
	return chat.SentMessage{
		ID:        resp.ID,
		Timestamp: resp.Timestamp.UnixMilli(),
		SenderID:  c.ownID(),
		ChatKind:  chatKindOf(chatJID),
	}, nil
}
