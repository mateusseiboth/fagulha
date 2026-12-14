package telegram

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gotd/td/tg"
	"github.com/gotd/td/tgerr"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

type recordingListener struct {
	mu       sync.Mutex
	chats    []history.ChatInfo
	messages []domain.Message
	stops    int
}

func (r *recordingListener) OnMessage(info history.ChatInfo, msg domain.Message) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.chats = append(r.chats, info)
	r.messages = append(r.messages, msg)
}

func (r *recordingListener) OnStopped(error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.stops++
}

// newOfflineClient builds the real gotd adapter without ever calling Start: no connection is opened.
func newOfflineClient(t *testing.T) (*gotdClient, *recordingListener) {
	t.Helper()
	client, err := newGotdClient(context.Background(), testkit.NewDatabase(t), Credentials{APIID: 1, APIHash: "teste"})
	if err != nil {
		t.Fatalf("erro ao criar cliente: %v", err)
	}
	t.Cleanup(func() { _ = client.Close() })
	listener := &recordingListener{}
	client.SetListener(listener)
	return client, listener
}

func TestHasSessionFollowsStoredSession(t *testing.T) {
	client, _ := newOfflineClient(t)
	ctx := context.Background()

	before, _ := client.HasSession(ctx)
	_ = client.sessions.StoreSession(ctx, []byte("sessão"))
	after, _ := client.HasSession(ctx)

	if before || !after {
		t.Fatalf("sessão inesperada: antes %v depois %v", before, after)
	}
}

func TestOperationsBeforeStartFailWithoutNetwork(t *testing.T) {
	client, _ := newOfflineClient(t)
	ctx := context.Background()

	_, errStatus := client.AuthStatus(ctx)
	_, errCode := client.SendCode(ctx, "+5511999999999")
	_, errDialogs := client.FetchDialogs(ctx)
	_, errSend := client.SendText(ctx, chat.OutgoingText{ChatID: "user:5", Text: "oi"})

	for _, err := range []error{errStatus, errCode, errDialogs, errSend} {
		if !errors.Is(err, ErrNotRunning) {
			t.Fatalf("esperava ErrNotRunning, veio %v", err)
		}
	}
}

func TestLogoutOfflineForgetsSessionAndPeers(t *testing.T) {
	client, _ := newOfflineClient(t)
	ctx := context.Background()
	_ = client.sessions.StoreSession(ctx, []byte("sessão"))
	_ = client.peers.Save(ctx, peerRecord{ChatID: "user:5", Kind: domain.ChatKindDirect, AccessHash: 55})

	if err := client.Logout(ctx); err != nil {
		t.Fatalf("logout offline falhou: %v", err)
	}

	has, _ := client.HasSession(ctx)
	_, peerErr := client.peers.Find(ctx, "user:5")
	if has || !errors.Is(peerErr, ErrUnknownChat) {
		t.Fatalf("logout precisa apagar sessão e contatos: %v %v", has, peerErr)
	}
}

func TestIncomingUpdateReachesListenerAndSavesPeers(t *testing.T) {
	client, listener := newOfflineClient(t)
	ctx := context.Background()
	update := &tg.UpdateNewMessage{Message: &tg.Message{ID: 20, PeerID: &tg.PeerUser{UserID: 5}, Date: 10, Message: "oi"}}

	if err := client.handleNewMessage(ctx, entities, update); err != nil {
		t.Fatalf("erro ao tratar update: %v", err)
	}

	if len(listener.messages) != 1 || listener.messages[0].ID != "20" || listener.chats[0].Title != "Ana Souza" {
		t.Fatalf("listener recebeu %+v / %+v", listener.messages, listener.chats)
	}
	peer, err := client.peers.Find(ctx, "user:5")
	if err != nil || peer.AccessHash != 55 {
		t.Fatalf("peer não salvo: %+v %v", peer, err)
	}
}

func TestIncomingChannelUpdateReachesListener(t *testing.T) {
	client, listener := newOfflineClient(t)
	update := &tg.UpdateNewChannelMessage{Message: &tg.Message{ID: 40, PeerID: &tg.PeerChannel{ChannelID: 9}, Date: 10, Message: "oi"}}

	_ = client.handleNewChannelMessage(context.Background(), entities, update)

	if len(listener.chats) != 1 || listener.chats[0] != (history.ChatInfo{ID: "channel:9", Title: "Devs", Kind: domain.ChatKindGroup}) {
		t.Fatalf("listener recebeu %+v", listener.chats)
	}
}

func TestServiceUpdateIsIgnored(t *testing.T) {
	client, listener := newOfflineClient(t)

	_ = client.handleNewMessage(context.Background(), entities, &tg.UpdateNewMessage{Message: &tg.MessageService{ID: 1}})

	if len(listener.messages) != 0 {
		t.Fatalf("mensagem de serviço não chega ao listener: %+v", listener.messages)
	}
}

func TestTranslateRPCError(t *testing.T) {
	cases := map[string]error{
		"PHONE_NUMBER_INVALID":  ErrInvalidPhone,
		"PHONE_CODE_INVALID":    ErrInvalidCode,
		"PHONE_CODE_EXPIRED":    ErrInvalidCode,
		"PASSWORD_HASH_INVALID": ErrInvalidPassword,
	}
	for code, want := range cases {
		if got := translateRPCError(tgerr.New(400, code)); !errors.Is(got, want) {
			t.Fatalf("%s: esperava %v, veio %v", code, want, got)
		}
	}
	other := errors.New("rede")
	if got := translateRPCError(other); !errors.Is(got, other) || got.Error() != other.Error() {
		t.Fatalf("erro desconhecido precisa passar igual: %v", got)
	}
}

func TestBuildAccount(t *testing.T) {
	got := buildAccount(&tg.User{ID: 1, FirstName: "Eu", LastName: "Mesmo"})

	if *got != (domain.Account{ID: "user:1", Name: "Eu Mesmo"}) {
		t.Fatalf("conta inesperada: %+v", got)
	}
}

func TestCloseWithoutStartIsSafe(t *testing.T) {
	client, err := newGotdClient(context.Background(), testkit.NewDatabase(t), Credentials{APIID: 1, APIHash: "x"})
	if err != nil {
		t.Fatalf("erro ao criar cliente: %v", err)
	}

	if err := client.Close(); err != nil {
		t.Fatalf("close sem start falhou: %v", err)
	}
}

func TestAwaitStartGivesUpAfterTimeoutAndStopsTheRun(t *testing.T) {
	client, _ := newOfflineClient(t)
	done := make(chan struct{})
	run := &gotdRun{ready: make(chan struct{}), done: done, cancel: func() { close(done) }}
	client.run = run

	err := client.awaitStart(context.Background(), run, time.Millisecond)

	if !errors.Is(err, ErrStartTimeout) {
		t.Fatalf("esperava ErrStartTimeout, veio %v", err)
	}
	if _, running := client.currentRun(); running == nil {
		t.Fatal("run abandonado precisa ser liberado")
	}
}

func TestAwaitStartReturnsWhenReady(t *testing.T) {
	client, _ := newOfflineClient(t)
	ready := make(chan struct{})
	close(ready)

	err := client.awaitStart(context.Background(), &gotdRun{ready: ready, done: make(chan struct{})}, time.Second)

	if err != nil {
		t.Fatalf("pronto não é erro: %v", err)
	}
}

func TestStartsUnavailableAndRemembersAvailabilityBeforeStart(t *testing.T) {
	client, _ := newOfflineClient(t)
	before := client.isAvailable()

	err := client.SetAvailable(context.Background(), true)

	if before || err != nil || !client.isAvailable() {
		t.Fatalf("presença inesperada: antes %v, erro %v, depois %v", before, err, client.isAvailable())
	}
}
