package whatsapp

import (
	"context"
	"sync"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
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

func (f *fakeClient) SetListener(Listener) {}

func (f *fakeClient) Close() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.closed = true
	return nil
}
