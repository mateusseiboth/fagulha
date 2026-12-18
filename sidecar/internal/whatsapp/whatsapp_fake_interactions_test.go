package whatsapp

import (
	"context"
	"io"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// The methods below complete fakeClient and recordingListener for the interaction, sticker and chat
// setting contracts; the existing tests do not exercise them.

func (f *fakeClient) SubscribePresence(context.Context, string) error { return nil }

func (f *fakeClient) SetAvailable(_ context.Context, available bool) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.available = available
	return nil
}

func (f *fakeClient) isAvailable() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.available
}

func (f *fakeClient) SendTyping(context.Context, string, domain.TypingState) error { return nil }

func (f *fakeClient) React(context.Context, domain.Message, string) error { return nil }

func (f *fakeClient) Revoke(context.Context, domain.Message) error { return nil }

func (f *fakeClient) Edit(context.Context, domain.Message, string) error { return nil }

func (f *fakeClient) Forward(context.Context, domain.Message, string) (chat.SentMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.sent, f.sendErr
}

func (f *fakeClient) ListMembers(context.Context, string) ([]domain.Member, error) { return nil, nil }

func (f *fakeClient) Archive(context.Context, domain.Chat, bool) error { return nil }

func (f *fakeClient) ListStickers(context.Context) ([]domain.StickerItem, error) { return nil, nil }

func (f *fakeClient) DownloadSticker(context.Context, string, io.Writer) (domain.StickerItem, error) {
	return domain.StickerItem{}, chat.ErrStickerNotFound
}

func (f *fakeClient) SendSticker(context.Context, chat.OutgoingSticker) (chat.SentMessage, domain.Media, error) {
	return chat.SentMessage{}, domain.Media{}, chat.ErrStickerNotFound
}

func (r *recordingListener) OnMessageChanged(string, string, chat.MessageChange) {}
func (r *recordingListener) OnTyping(domain.Typing)                              {}
func (r *recordingListener) OnPresence(domain.Presence)                          {}
func (r *recordingListener) OnChatMuted(string, int64)                           {}
func (r *recordingListener) OnChatArchived(string, bool)                         {}
func (r *recordingListener) OnChatRead(chatID string)                            { r.record("read:" + chatID) }
func (r *recordingListener) OnStickersChanged()                                  {}
