package telegram

import (
	"context"
	"io"
	"sync"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// fakeClient stands in for gotd: it never opens a connection.
type fakeClient struct {
	mu            sync.Mutex
	hasSession    bool
	authorized    *domain.Account
	startErr      error
	sendCodeErr   error
	signInErr     error
	passwordErr   error
	dialogs       []Dialog
	history       []domain.Message
	historyErr    error
	sent          chat.SentMessage
	starts        int
	logouts       int
	closed        bool
	lastPhone     string
	lastSignIn    [3]string
	lastPassword  string
	lastFetch     [2]string
	lastFetchSize int
	lastText      chat.OutgoingText
	lastRead      domain.Message
	lastMedia     chat.OutgoingMedia
	available     bool
	avatar        []byte
	download      []byte
}

func (f *fakeClient) HasSession(context.Context) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.hasSession, nil
}

func (f *fakeClient) Start(context.Context) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.starts++
	return f.startErr
}

func (f *fakeClient) AuthStatus(context.Context) (*domain.Account, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.authorized, nil
}

func (f *fakeClient) SendCode(_ context.Context, phone string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastPhone = phone
	return "hash-1", f.sendCodeErr
}

func (f *fakeClient) SignIn(_ context.Context, phone, code, codeHash string) (*domain.Account, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastSignIn = [3]string{phone, code, codeHash}
	return me, f.signInErr
}

func (f *fakeClient) CheckPassword(_ context.Context, password string) (*domain.Account, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastPassword = password
	return me, f.passwordErr
}

func (f *fakeClient) Logout(context.Context) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.logouts++
	f.hasSession = false
	return nil
}

func (f *fakeClient) FetchDialogs(context.Context) ([]Dialog, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.dialogs, nil
}

func (f *fakeClient) FetchHistory(_ context.Context, chatID, beforeID string, limit int) ([]domain.Message, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastFetch = [2]string{chatID, beforeID}
	f.lastFetchSize = limit
	return f.history, f.historyErr
}

func (f *fakeClient) SendText(_ context.Context, text chat.OutgoingText) (chat.SentMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastText = text
	return f.sent, nil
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
	return f.sent, nil
}

func (f *fakeClient) DownloadMedia(_ context.Context, _ domain.Message, dst io.Writer) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	_, err := dst.Write(f.download)
	return err
}

func (f *fakeClient) FetchAvatar(context.Context, string) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.avatar, nil
}

func (f *fakeClient) SetListener(Listener) {}

func (f *fakeClient) Close() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.closed = true
	return nil
}
