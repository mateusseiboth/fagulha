package whatsapp

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"sync"
	"sync/atomic"
	"testing"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/proto/waHistorySync"
	"go.mau.fi/whatsmeow/proto/waSyncAction"
	"go.mau.fi/whatsmeow/proto/waWeb"
	"go.mau.fi/whatsmeow/types"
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
	renamed   []history.ChatInfo
	pictures  []string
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

func (r *recordingListener) OnChatRenamed(chat history.ChatInfo) {
	r.record("renamed")
	r.mu.Lock()
	defer r.mu.Unlock()
	r.renamed = append(r.renamed, chat)
}

func (r *recordingListener) OnNamesSynced() { r.record("namesSynced") }

func (r *recordingListener) OnPictureChanged(chatID string) {
	r.record("picture")
	r.mu.Lock()
	defer r.mu.Unlock()
	r.pictures = append(r.pictures, chatID)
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

	got := listener.messages[0].chat
	if got.Title != "+55 11 88888-8888" || !got.IsFallbackTitle {
		t.Fatalf("título inesperado: %+v", got)
	}
}

func TestLIDMessageIsDirectChatNamedByPushName(t *testing.T) {
	client, listener := newOfflineClient(t)

	client.handleEvent(buildEvent(anaLID, anaLID, &waE2E.Message{Conversation: proto.String("oi")}))

	got := listener.messages[0]
	if got.chat != (history.ChatInfo{ID: anaLID.String(), Title: "Ana", Kind: domain.ChatKindDirect}) || got.msgs[0].SenderName != "Ana" {
		t.Fatalf("conversa LID inesperada: %+v", got)
	}
}

func TestGroupMessageWithoutNetworkGetsFallbackTitleAndSenderNumber(t *testing.T) {
	client, listener := newOfflineClient(t)
	evt := buildEvent(groupJID, anaJID, &waE2E.Message{Conversation: proto.String("oi")})
	evt.Info.PushName = ""

	client.handleEvent(evt)

	got := listener.messages[0]
	if got.chat.Kind != domain.ChatKindGroup || got.chat.Title != "Grupo" || !got.chat.IsFallbackTitle {
		t.Fatalf("chat inesperado: %+v", got.chat)
	}
	if got.msgs[0].SenderName != "+55 11 88888-8888" {
		t.Fatalf("remetente sem nome precisa do número: %q", got.msgs[0].SenderName)
	}
}

func TestMediaMessageKeepsDownloadData(t *testing.T) {
	client, _ := newOfflineClient(t)
	image := &waE2E.ImageMessage{DirectPath: proto.String("/v/a"), Mimetype: proto.String("image/jpeg")}

	client.handleEvent(buildEvent(anaJID, anaJID, &waE2E.Message{ImageMessage: image}))

	stored, err := client.media.Find(context.Background(), anaJID.String(), "ABC123")
	if err != nil || stored.GetImageMessage().GetDirectPath() != "/v/a" {
		t.Fatalf("dados de download não foram guardados: %v (%v)", stored, err)
	}
}

func TestDownloadMediaWithoutDataIsUnavailable(t *testing.T) {
	client, _ := newOfflineClient(t)
	msg := domain.Message{ID: "antiga", ChatID: anaJID.String(), Media: &domain.Media{Kind: domain.MediaKindImage}}

	err := client.DownloadMedia(context.Background(), msg, io.Discard)

	if !errors.Is(err, chat.ErrMediaUnavailable) {
		t.Fatalf("mensagem sem dados de download: %v", err)
	}
}

func TestNameEventsRenameChats(t *testing.T) {
	client, listener := newOfflineClient(t)
	groupName := &types.GroupName{Name: "Família"}

	client.handleEvent(&events.PushName{JID: anaJID, NewPushName: "Aninha"})
	client.handleEvent(&events.Contact{JID: anaJID})
	client.handleEvent(&events.BusinessName{JID: anaJID})
	client.handleEvent(&events.GroupInfo{JID: groupJID, Name: groupName})
	client.handleEvent(&events.JoinedGroup{GroupInfo: types.GroupInfo{JID: groupJID, GroupName: types.GroupName{Name: "Família 2"}}})

	assertCalls(t, listener.snapshot(), "renamed", "renamed", "renamed", "renamed", "renamed")
	if listener.renamed[3].Title != "Família" || listener.renamed[4].Title != "Família 2" {
		t.Fatalf("nome do grupo inesperado: %+v", listener.renamed)
	}
	if listener.renamed[0].ID != anaJID.String() {
		t.Fatalf("conversa renomeada errada: %+v", listener.renamed[0])
	}
}

func TestSyncAndPictureEventsReachListener(t *testing.T) {
	client, listener := newOfflineClient(t)

	client.handleEvent(&events.AppStateSyncComplete{})
	client.handleEvent(&events.Picture{JID: anaJID})

	assertCalls(t, listener.snapshot(), "namesSynced", "picture")
	if listener.pictures[0] != anaJID.String() {
		t.Fatalf("foto trocada de quem? %v", listener.pictures)
	}
}

func TestResolveChatNamesStoredChat(t *testing.T) {
	client, _ := newOfflineClient(t)

	got := client.ResolveChat(context.Background(), history.ChatInfo{ID: anaJID.String()})
	bad := client.ResolveChat(context.Background(), history.ChatInfo{ID: "não é jid@@"})

	if got.Title != "+55 11 88888-8888" || !got.IsFallbackTitle || got.Kind != domain.ChatKindDirect {
		t.Fatalf("conversa sem contato precisa do número: %+v", got)
	}
	if bad.Title != "" {
		t.Fatalf("id inválido não ganha nome: %+v", bad)
	}
}

func TestMediaCallsRejectInvalidChatBeforeNetwork(t *testing.T) {
	client, _ := newOfflineClient(t)
	ctx := context.Background()
	channel := types.NewJID("123", types.NewsletterServer).String()

	_, errAvatar := client.FetchAvatar(ctx, "nada")
	_, errSend := client.SendMedia(ctx, chat.OutgoingMedia{ChatID: "nada"})
	_, errChannel := client.SendMedia(ctx, chat.OutgoingMedia{ChatID: channel, Media: domain.Media{Kind: domain.MediaKindImage}})

	testkit.AssertCode(t, errAvatar, protocol.CodeInvalidRequest)
	testkit.AssertCode(t, errSend, protocol.CodeInvalidRequest)
	testkit.AssertCode(t, errChannel, protocol.CodeInvalidRequest)
}

func TestReactionIsNotForwarded(t *testing.T) {
	client, listener := newOfflineClient(t)

	client.handleEvent(buildEvent(anaJID, anaJID, &waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Text: proto.String("👍")}}))

	assertCalls(t, listener.snapshot())
}

func TestHistorySyncConversationWithoutNameGetsNumber(t *testing.T) {
	client, listener := newOfflineClient(t)
	sync := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{{
		ID: proto.String(anaJID.String()),
	}}}}

	client.handleEvent(sync)

	if got := listener.histories[0].chat; got.Title != "+55 11 88888-8888" || !got.IsFallbackTitle {
		t.Fatalf("conversa importada sem nome: %+v", got)
	}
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
	if got.chat.Title != "Ana Paula" || got.unread != 2 || len(got.msgs) != 1 || got.msgs[0].Text != "antiga" ||
		got.msgs[0].SenderName != "Ana" {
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

func TestStartsUnavailableAndRemembersAvailabilityOffline(t *testing.T) {
	client, _ := newOfflineClient(t)
	before := client.isAvailable()

	err := client.SetAvailable(context.Background(), true)

	if before || err != nil || !client.isAvailable() {
		t.Fatalf("presença inesperada: antes %v, erro %v, depois %v", before, err, client.isAvailable())
	}
}

func TestAnnouncedPresenceFollowsAvailability(t *testing.T) {
	if presenceOf(true) != types.PresenceAvailable || presenceOf(false) != types.PresenceUnavailable {
		t.Fatal("disponível anuncia available; ausente anuncia unavailable")
	}
}

// Mensagem que chega pelo LID de quem já tem telefone conhecido vai para a conversa do telefone, e a
// própria mensagem também, senão a lista mostraria a pessoa duas vezes.
func TestLIDMessageOfKnownPhoneGoesToThePhoneChat(t *testing.T) {
	client, listener := newOfflineClient(t)
	book := &fakeContactBook{alts: map[types.JID]types.JID{anaLID: anaPN, anaPN: anaLID}}
	client.names = newNameResolver(book, &fakeGroupSource{}, func() string { return "Eu" })

	client.handleEvent(buildEvent(anaLID, anaLID, &waE2E.Message{Conversation: proto.String("oi")}))

	got := listener.messages[0]
	if got.chat.ID != anaPN.String() || got.msgs[0].ChatID != anaPN.String() {
		t.Fatalf("esperava a conversa do telefone: %+v", got)
	}
}

// Lida no celular (ou em outro aparelho): zera aqui também. "Marcar como não lida" não muda nada.
func TestChatReadOnAnotherDeviceReachesListener(t *testing.T) {
	client, listener := newOfflineClient(t)
	read := func(isRead bool) *events.MarkChatAsRead {
		return &events.MarkChatAsRead{JID: anaJID, Action: &waSyncAction.MarkChatAsReadAction{Read: proto.Bool(isRead)}}
	}

	client.handleEvent(read(false))
	client.handleEvent(read(true))

	assertCalls(t, listener.snapshot(), "read:"+anaJID.String())
}
