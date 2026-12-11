package whatsapp

import (
	"context"
	"database/sql"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waHistorySync"
	"go.mau.fi/whatsmeow/proto/waWeb"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/database"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

type receivedChat struct {
	chat   history.ChatInfo
	unread int
	msgs   []domain.Message
}

type recordingListener struct {
	mu        sync.Mutex
	calls     []string
	qrCodes   []string
	messages  []receivedChat
	histories []receivedChat
}

func (r *recordingListener) record(call string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.calls = append(r.calls, call)
}

func (r *recordingListener) OnQR(code string) {
	r.record("qr")
	r.mu.Lock()
	defer r.mu.Unlock()
	r.qrCodes = append(r.qrCodes, code)
}

func (r *recordingListener) OnPairingFailed() { r.record("pairingFailed") }
func (r *recordingListener) OnConnected()     { r.record("connected") }
func (r *recordingListener) OnDisconnected()  { r.record("disconnected") }
func (r *recordingListener) OnLoggedOut()     { r.record("loggedOut") }

func (r *recordingListener) OnMessage(chat history.ChatInfo, msg domain.Message) {
	r.record("message")
	r.mu.Lock()
	defer r.mu.Unlock()
	r.messages = append(r.messages, receivedChat{chat: chat, msgs: []domain.Message{msg}})
}

func (r *recordingListener) OnHistoryChat(chat history.ChatInfo, unread int, msgs []domain.Message) {
	r.record("history")
	r.mu.Lock()
	defer r.mu.Unlock()
	r.histories = append(r.histories, receivedChat{chat: chat, unread: unread, msgs: msgs})
}

func (r *recordingListener) snapshot() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]string(nil), r.calls...)
}

var offlineDatabases atomic.Int64

// newOfflineClient builds the real whatsmeow adapter over an in-memory store. Nothing here dials
// WhatsApp: the client is never connected.
func newOfflineClient(t *testing.T) (*whatsmeowClient, *recordingListener) {
	t.Helper()
	name := fmt.Sprintf("file:wa%d?mode=memory&cache=shared&_pragma=foreign_keys(1)", offlineDatabases.Add(1))
	db, err := sql.Open(database.DriverName, name)
	if err != nil {
		t.Fatalf("erro ao abrir banco: %v", err)
	}
	client, err := newWhatsmeowClient(context.Background(), db)
	if err != nil {
		t.Fatalf("erro ao criar cliente: %v", err)
	}
	t.Cleanup(func() { _ = client.Close() })
	listener := &recordingListener{}
	client.SetListener(listener)
	return client, listener
}

func TestNewDeviceHasNoSessionNorAccount(t *testing.T) {
	client, _ := newOfflineClient(t)

	if client.HasSession() || client.Account() != nil {
		t.Fatal("aparelho novo não tem sessão")
	}
}

func TestConnectionEventsReachListener(t *testing.T) {
	client, listener := newOfflineClient(t)

	client.handleEvent(&events.Connected{})
	client.handleEvent(&events.Disconnected{})
	client.handleEvent(&events.LoggedOut{})
	client.handleEvent(&events.Receipt{})

	assertCalls(t, listener.snapshot(), "connected", "disconnected", "loggedOut")
}

func TestDirectMessageUsesPushNameAsTitle(t *testing.T) {
	client, listener := newOfflineClient(t)

	client.handleEvent(buildEvent(anaJID, anaJID, &waE2E.Message{Conversation: proto.String("oi")}))

	if len(listener.messages) != 1 {
		t.Fatalf("esperava 1 mensagem, veio %v", listener.snapshot())
	}
	got := listener.messages[0].chat
	if got != (history.ChatInfo{ID: anaJID.String(), Title: "Ana", Kind: domain.ChatKindDirect}) {
		t.Fatalf("chat inesperado: %+v", got)
	}
}

func TestDirectMessageFromMeFallsBackToPhone(t *testing.T) {
	client, listener := newOfflineClient(t)
	evt := buildEvent(anaJID, anaJID, &waE2E.Message{Conversation: proto.String("oi")})
	evt.Info.IsFromMe = true
	evt.Info.PushName = "Eu"

	client.handleEvent(evt)

	if got := listener.messages[0].chat.Title; got != "5511888888888" {
		t.Fatalf("título inesperado: %s", got)
	}
}

func TestGroupMessageWithoutNetworkKeepsTitleEmpty(t *testing.T) {
	client, listener := newOfflineClient(t)

	client.handleEvent(buildEvent(groupJID, anaJID, &waE2E.Message{Conversation: proto.String("oi")}))

	got := listener.messages[0].chat
	if got.Kind != domain.ChatKindGroup || got.Title != "" {
		t.Fatalf("chat inesperado: %+v", got)
	}
}

func TestReactionIsNotForwarded(t *testing.T) {
	client, listener := newOfflineClient(t)

	client.handleEvent(buildEvent(anaJID, anaJID, &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Text: proto.String("👍")}}))

	assertCalls(t, listener.snapshot())
}

func TestHistorySyncBecomesHistoryChats(t *testing.T) {
	client, listener := newOfflineClient(t)
	webMsg := &waWeb.WebMessageInfo{
		Key:              &waCommon.MessageKey{RemoteJID: proto.String(anaJID.String()), FromMe: proto.Bool(false), ID: proto.String("H1")},
		Message:          &waE2E.Message{Conversation: proto.String("antiga")},
		MessageTimestamp: proto.Uint64(1_700_000_000),
		PushName:         proto.String("Ana"),
	}
	sync := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{{
		ID:          proto.String(anaJID.String()),
		Name:        proto.String("Ana Paula"),
		UnreadCount: proto.Uint32(2),
		Messages:    []*waHistorySync.HistorySyncMsg{{Message: webMsg}},
	}}}}

	client.handleEvent(sync)

	if len(listener.histories) != 1 {
		t.Fatalf("esperava 1 chat importado, veio %v", listener.snapshot())
	}
	got := listener.histories[0]
	if got.chat.Title != "Ana Paula" || got.unread != 2 || len(got.msgs) != 1 || got.msgs[0].Text != "antiga" {
		t.Fatalf("histórico inesperado: %+v", got)
	}
	if got.msgs[0].Timestamp != 1_700_000_000_000 {
		t.Fatalf("timestamp precisa ser em milissegundos: %d", got.msgs[0].Timestamp)
	}
}

func TestQRChannelItemsReachListener(t *testing.T) {
	client, listener := newOfflineClient(t)
	items := make(chan whatsmeow.QRChannelItem, 3)
	items <- whatsmeow.QRChannelItem{Event: whatsmeow.QRChannelEventCode, Code: "2@a"}
	items <- whatsmeow.QRChannelSuccess
	items <- whatsmeow.QRChannelTimeout
	close(items)

	client.watchQR(items)

	assertCalls(t, listener.snapshot(), "qr", "pairingFailed")
	if listener.qrCodes[0] != "2@a" {
		t.Fatalf("código inesperado: %v", listener.qrCodes)
	}
}

func TestLogoutWithoutSessionDoesNothing(t *testing.T) {
	client, _ := newOfflineClient(t)

	if err := client.Logout(context.Background()); err != nil {
		t.Fatalf("logout sem sessão falhou: %v", err)
	}
}

func TestSendTextRejectsInvalidChatBeforeNetwork(t *testing.T) {
	client, _ := newOfflineClient(t)

	_, err := client.SendText(context.Background(), chat.OutgoingText{ChatID: "nada", Text: "oi"})

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
}

func TestMarkReadOwnMessageSkipsReceipt(t *testing.T) {
	client, _ := newOfflineClient(t)

	err := client.MarkRead(context.Background(), domain.Message{ID: "m", ChatID: anaJID.String(), FromMe: true})

	if err != nil {
		t.Fatalf("mensagem própria não gera recibo: %v", err)
	}
}

func assertCalls(t *testing.T, got []string, want ...string) {
	t.Helper()
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("chamadas %v, esperava %v", got, want)
	}
}

func TestDiscardPairingSwapsClientWithoutSession(t *testing.T) {
	client, _ := newOfflineClient(t)
	before := client.current()

	client.discardPairing()

	if client.current() == before {
		t.Fatal("tentativa de pareamento que falhou precisa de um cliente novo")
	}
}
