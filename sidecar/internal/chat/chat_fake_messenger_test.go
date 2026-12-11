package chat_test

import (
	"context"
	"io"
	"sync"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// fakeMessenger stands in for the network side of a provider; nothing here leaves the process.
type fakeMessenger struct {
	mu          sync.Mutex
	sent        chat.SentMessage
	sendErr     error
	avatar      []byte
	avatarErr   error
	avatarCalls int
	download    []byte
	downloadErr error
	downloads   int
	lastMedia   chat.OutgoingMedia
}

func (f *fakeMessenger) SendText(context.Context, chat.OutgoingText) (chat.SentMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.sent, f.sendErr
}

func (f *fakeMessenger) MarkRead(context.Context, domain.Message) error { return nil }

func (f *fakeMessenger) FetchAvatar(context.Context, string) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.avatarCalls++
	return f.avatar, f.avatarErr
}

func (f *fakeMessenger) DownloadMedia(_ context.Context, _ domain.Message, dst io.Writer) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.downloads++
	if f.downloadErr != nil {
		return f.downloadErr
	}
	_, err := dst.Write(f.download)
	return err
}

func (f *fakeMessenger) SendMedia(_ context.Context, media chat.OutgoingMedia) (chat.SentMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastMedia = media
	return f.sent, f.sendErr
}
