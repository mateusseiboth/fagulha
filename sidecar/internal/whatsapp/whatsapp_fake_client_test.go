package whatsapp

import (
	"context"
	"io"
	"sync"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

// fakeClient stands in for whatsmeow: it never opens a socket.
type fakeClient struct {
	mu          sync.Mutex
	hasSession  bool
	account     *domain.Account
	connectErr  error
	sendErr     error
	sent        chat.SentMessage
	connects    int
	disconnects int
	logouts     int
	closed      bool
	lastText    chat.OutgoingText
	lastRead    domain.Message
	lastMedia   chat.OutgoingMedia
	titles      map[string]string
	available   bool
	aliases     map[string]string
	moved       [][2]string
}

func (f *fakeClient) HasSession() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.hasSession
}

func (f *fakeClient) Account() *domain.Account {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.account
}

func (f *fakeClient) Connect() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.connects++
	return f.connectErr
}

func (f *fakeClient) Disconnect() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.disconnects++
}

func (f *fakeClient) Logout(context.Context) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.logouts++
	f.hasSession = false
	return nil
}

func (f *fakeClient) SendText(_ context.Context, text chat.OutgoingText) (chat.SentMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastText = text
	return f.sent, f.sendErr
}

func (f *fakeClient) MarkRead(_ context.Context, msg domain.Message) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastRead = msg
	return nil
}

func (f *fakeClient) SendMedia(_ context.Context, media chat.OutgoingMedia) (chat.SentMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastMedia = media
	return f.sent, f.sendErr
}

func (f *fakeClient) DownloadMedia(context.Context, domain.Message, io.Writer) error {
	return chat.ErrMediaUnavailable
}

func (f *fakeClient) FetchAvatar(context.Context, string) ([]byte, error) { return nil, nil }

func (f *fakeClient) ResolveChat(_ context.Context, info history.ChatInfo) history.ChatInfo {
	f.mu.Lock()
	defer f.mu.Unlock()
	return history.ChatInfo{ID: info.ID, Title: f.titles[info.ID]}
}

func (f *fakeClient) SetListener(Listener) {}

func (f *fakeClient) Close() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.closed = true
	return nil
}

func (f *fakeClient) CanonicalChatID(_ context.Context, chatID string) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	if alias, found := f.aliases[chatID]; found {
		return alias
	}
	return chatID
}

func (f *fakeClient) MoveChatData(_ context.Context, fromID, intoID string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.moved = append(f.moved, [2]string{fromID, intoID})
	return nil
}
