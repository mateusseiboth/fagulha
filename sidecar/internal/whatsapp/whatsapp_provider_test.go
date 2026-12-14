package whatsapp

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

var me = &domain.Account{ID: "5511999999999@s.whatsapp.net", Name: "Eu"}

var anaChat = history.ChatInfo{ID: "5511888888888@s.whatsapp.net", Title: "Ana", Kind: domain.ChatKindDirect}

func newTestProvider(t *testing.T, client *fakeClient) (*WhatsAppProvider, *testkit.RecordingEmitter) {
	t.Helper()
	chats, emitter := testkit.NewChatService(t, "whatsapp")
	return newWhatsAppProvider(client, chats, emitter), emitter
}

func connectedProvider(t *testing.T, client *fakeClient) (*WhatsAppProvider, *testkit.RecordingEmitter) {
	t.Helper()
	client.hasSession = true
	client.account = me
	p, emitter := newTestProvider(t, client)
	call(t, p, "connect", "")
	p.OnConnected()
	return p, emitter
}

func call(t *testing.T, p *WhatsAppProvider, method, params string) any {
	t.Helper()
	result, err := p.Handle(context.Background(), method, json.RawMessage(params))
	if err != nil {
		t.Fatalf("%s falhou: %v", method, err)
	}
	return result
}

func callErr(p *WhatsAppProvider, method, params string) error {
	_, err := p.Handle(context.Background(), method, json.RawMessage(params))
	return err
}

// receive simulates one incoming message, "R1", from Ana.
func receive(t *testing.T, p *WhatsAppProvider) domain.Message {
	t.Helper()
	msg := domain.Message{ID: "R1", ChatID: anaChat.ID, SenderID: anaChat.ID, SenderName: "Ana", Timestamp: 1000, Text: "oi R1"}
	p.OnMessage(anaChat, msg)
	return msg
}

func TestNameIsWhatsApp(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	if p.Name() != "whatsapp" {
		t.Fatalf("nome inesperado: %s", p.Name())
	}
}

func TestStatusStartsDisconnectedWithoutTouchingNetwork(t *testing.T) {
	client := &fakeClient{}
	p, _ := newTestProvider(t, client)

	got := call(t, p, "status", "").(domain.ProviderStatus)

	if got.State != domain.StateDisconnected || client.connects != 0 {
		t.Fatalf("status inesperado: %+v, conexões %d", got, client.connects)
	}
}

func TestConnectWithSessionGoesConnectingThenConnected(t *testing.T) {
	client := &fakeClient{hasSession: true, account: me}
	p, emitter := newTestProvider(t, client)

	got := call(t, p, "connect", "").(domain.ProviderStatus)
	p.OnConnected()

	if got.State != domain.StateConnecting || client.connects != 1 {
		t.Fatalf("connect inesperado: %+v", got)
	}
	last, _ := emitter.LastNamed("whatsapp.status")
	if status := last.Data.(domain.ProviderStatus); status.State != domain.StateConnected || status.Account.ID != me.ID {
		t.Fatalf("status final inesperado: %+v", status)
	}
}

func TestConnectWithoutSessionWaitsForPairingAndEmitsQR(t *testing.T) {
	client := &fakeClient{}
	p, emitter := newTestProvider(t, client)

	got := call(t, p, "connect", "").(domain.ProviderStatus)
	p.OnQR("2@codigo")

	if got.State != domain.StatePairing {
		t.Fatalf("esperava pairing, veio %+v", got)
	}
	qr, found := emitter.LastNamed("whatsapp.qr")
	if !found || qr.Data.(QRCode).Code != "2@codigo" {
		t.Fatalf("evento de QR inesperado: %+v", qr)
	}
}

func TestQREventSerializesAsCodeObject(t *testing.T) {
	raw, _ := json.Marshal(QRCode{Code: "2@x"})

	if string(raw) != `{"code":"2@x"}` {
		t.Fatalf("json inesperado: %s", raw)
	}
}

func TestConnectWhileConnectingDoesNotConnectTwice(t *testing.T) {
	client := &fakeClient{hasSession: true}
	p, _ := newTestProvider(t, client)

	call(t, p, "connect", "")
	call(t, p, "connect", "")

	if client.connects != 1 {
		t.Fatalf("conectou %d vezes", client.connects)
	}
}

func TestConnectFailureGoesBackToDisconnected(t *testing.T) {
	client := &fakeClient{hasSession: true, connectErr: errors.New("sem rede")}
	p, _ := newTestProvider(t, client)

	err := callErr(p, "connect", "")

	testkit.AssertCode(t, err, protocol.CodeInternal)
	if got := call(t, p, "status", "").(domain.ProviderStatus); got.State != domain.StateDisconnected {
		t.Fatalf("esperava disconnected, veio %+v", got)
	}
}

func TestPairingFailureGoesBackToDisconnected(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})
	call(t, p, "connect", "")

	p.OnPairingFailed()

	if got := call(t, p, "status", "").(domain.ProviderStatus); got.State != domain.StateDisconnected {
		t.Fatalf("esperava disconnected, veio %+v", got)
	}
}

func TestDisconnectWhileConnectedMeansReconnecting(t *testing.T) {
	p, _ := connectedProvider(t, &fakeClient{})

	p.OnDisconnected()

	if got := call(t, p, "status", "").(domain.ProviderStatus); got.State != domain.StateConnecting {
		t.Fatalf("esperava connecting, veio %+v", got)
	}
}

func TestSendRequiresConnection(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	err := callErr(p, "messages.send", `{"chatId":"x@s.whatsapp.net","text":"oi"}`)

	testkit.AssertCode(t, err, protocol.CodeNotConnected)
}

func TestSendRejectsBlankText(t *testing.T) {
	p, _ := connectedProvider(t, &fakeClient{})

	err := callErr(p, "messages.send", `{"chatId":"x@s.whatsapp.net","text":"   "}`)

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
}

func TestSendStoresMessageAndReturnsIt(t *testing.T) {
	client := &fakeClient{sent: chat.SentMessage{ID: "S1", Timestamp: 5000, SenderID: me.ID, ChatKind: domain.ChatKindDirect}}
	p, emitter := connectedProvider(t, client)
	original := receive(t, p)

	got := call(t, p, "messages.send", `{"chatId":"`+anaChat.ID+`","text":"resposta","replyToId":"R1"}`).(domain.Message)

	want := domain.Message{
		ID: "S1", ChatID: anaChat.ID, SenderID: me.ID, SenderName: "Eu", FromMe: true, Timestamp: 5000,
		Text: "resposta", ReplyTo: &domain.ReplyTo{ID: "R1", Text: original.Text}, Status: domain.StatusSent,
	}
	assertMessage(t, got, want)
	if client.lastText.ReplyTo == nil || client.lastText.ReplyTo.ID != "R1" || client.lastText.Text != "resposta" {
		t.Fatalf("cliente recebeu %+v", client.lastText)
	}
	chatEvent, _ := emitter.LastNamed("whatsapp.chat")
	if chatEvent.Data.(domain.Chat).LastMessage.ID != "S1" {
		t.Fatalf("evento de chat sem a mensagem enviada: %+v", chatEvent)
	}
}

func TestSendWithUnknownReplyIsNotFound(t *testing.T) {
	p, _ := connectedProvider(t, &fakeClient{})

	err := callErr(p, "messages.send", `{"chatId":"`+anaChat.ID+`","text":"oi","replyToId":"nada"}`)

	testkit.AssertCode(t, err, protocol.CodeNotFound)
}

func TestSendFailureIsInternal(t *testing.T) {
	p, _ := connectedProvider(t, &fakeClient{sendErr: errors.New("socket fechado")})

	err := callErr(p, "messages.send", `{"chatId":"`+anaChat.ID+`","text":"oi"}`)

	testkit.AssertCode(t, err, protocol.CodeInternal)
}

func TestMarkReadSendsReceiptAndClearsUnread(t *testing.T) {
	client := &fakeClient{}
	p, _ := connectedProvider(t, client)
	msg := receive(t, p)

	got := call(t, p, "messages.markRead", `{"chatId":"`+anaChat.ID+`","messageId":"R1"}`)

	if _, isEmpty := got.(struct{}); !isEmpty {
		t.Fatalf("esperava {}, veio %#v", got)
	}
	if client.lastRead.ID != msg.ID {
		t.Fatalf("recibo não enviado: %+v", client.lastRead)
	}
	chats := call(t, p, "chats.list", "").([]domain.Chat)
	if chats[0].Unread != 0 {
		t.Fatalf("não lidas deveriam zerar: %d", chats[0].Unread)
	}
}

func TestMarkReadUnknownMessageIsNotFound(t *testing.T) {
	p, _ := connectedProvider(t, &fakeClient{})

	err := callErr(p, "messages.markRead", `{"chatId":"`+anaChat.ID+`","messageId":"nada"}`)

	testkit.AssertCode(t, err, protocol.CodeNotFound)
}

func TestMarkReadRequiresConnection(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	err := callErr(p, "messages.markRead", `{"chatId":"c","messageId":"m"}`)

	testkit.AssertCode(t, err, protocol.CodeNotConnected)
}

func TestIncomingMessageIsStoredAndEmitted(t *testing.T) {
	p, emitter := connectedProvider(t, &fakeClient{})

	msg := receive(t, p)

	event, found := emitter.LastNamed("whatsapp.message")
	if !found || event.Data.(domain.Message).ID != msg.ID {
		t.Fatalf("evento de mensagem ausente: %+v", event)
	}
	page := call(t, p, "messages.list", `{"chatId":"`+anaChat.ID+`"}`).([]domain.Message)
	if len(page) != 1 || page[0].ID != "R1" {
		t.Fatalf("histórico inesperado: %+v", page)
	}
}

func TestHistoryChatIsImported(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	p.OnHistoryChat(anaChat, 4, []domain.Message{{ID: "H1", ChatID: anaChat.ID, SenderID: "a", SenderName: "Ana", Timestamp: 1}})

	chats := call(t, p, "chats.list", "").([]domain.Chat)
	if len(chats) != 1 || chats[0].Unread != 4 || chats[0].LastMessage.ID != "H1" {
		t.Fatalf("chat importado inesperado: %+v", chats)
	}
}

func TestLogoutClearsHistoryAndDisconnects(t *testing.T) {
	client := &fakeClient{}
	p, _ := connectedProvider(t, client)
	receive(t, p)

	got := call(t, p, "logout", "").(domain.ProviderStatus)

	if got.State != domain.StateDisconnected || got.Account != nil || client.logouts != 1 {
		t.Fatalf("logout inesperado: %+v, logouts %d", got, client.logouts)
	}
	if chats := call(t, p, "chats.list", "").([]domain.Chat); len(chats) != 0 {
		t.Fatalf("histórico deveria sumir: %+v", chats)
	}
}

func TestRemoteLogoutClearsHistory(t *testing.T) {
	p, _ := connectedProvider(t, &fakeClient{})
	receive(t, p)

	p.OnLoggedOut()

	if got := call(t, p, "status", "").(domain.ProviderStatus); got.State != domain.StateDisconnected {
		t.Fatalf("esperava disconnected, veio %+v", got)
	}
	if chats := call(t, p, "chats.list", "").([]domain.Chat); len(chats) != 0 {
		t.Fatalf("histórico deveria sumir: %+v", chats)
	}
}

func TestUnknownMethod(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	testkit.AssertCode(t, callErr(p, "login.phone", ""), protocol.CodeUnknownMethod)
}

func TestCloseDisconnectsAndClosesClient(t *testing.T) {
	client := &fakeClient{}
	p, _ := newTestProvider(t, client)

	if err := p.Close(); err != nil {
		t.Fatalf("erro ao fechar: %v", err)
	}

	if client.disconnects != 1 || !client.closed {
		t.Fatalf("cliente não foi encerrado: %+v", client)
	}
}

func assertMessage(t *testing.T, got, want domain.Message) {
	t.Helper()
	gotJSON, _ := json.Marshal(got)
	wantJSON, _ := json.Marshal(want)
	if string(gotJSON) != string(wantJSON) {
		t.Fatalf("mensagem diferente\n got: %s\nwant: %s", gotJSON, wantJSON)
	}
}

func TestChatRenamedUpdatesHistoryAndEmits(t *testing.T) {
	p, emitter := newTestProvider(t, &fakeClient{})
	p.OnMessage(history.ChatInfo{ID: anaChat.ID, Kind: domain.ChatKindDirect}, domain.Message{ID: "R1", ChatID: anaChat.ID, Timestamp: 1, Text: "oi"})

	p.OnChatRenamed(history.ChatInfo{ID: anaChat.ID, Title: "Ana Paula", Kind: domain.ChatKindDirect})
	p.OnChatRenamed(history.ChatInfo{ID: "desconhecido@s.whatsapp.net", Title: "Bia"})

	last, _ := emitter.LastNamed("whatsapp.chat")
	if last.Data.(domain.Chat).Title != "Ana Paula" {
		t.Fatalf("evento sem nome novo: %+v", last.Data)
	}
	chats := call(t, p, "chats.list", "").([]domain.Chat)
	if len(chats) != 1 {
		t.Fatalf("nome de contato sem conversa não cria conversa: %+v", chats)
	}
}

func TestRenameUntitledNamesStoredChatsWithoutTitle(t *testing.T) {
	client := &fakeClient{titles: map[string]string{anaChat.ID: "Ana Paula"}}
	p, _ := newTestProvider(t, client)
	p.OnHistoryChat(history.ChatInfo{ID: anaChat.ID, Kind: domain.ChatKindDirect}, 0, nil)

	p.OnNamesSynced()

	chats := call(t, p, "chats.list", "").([]domain.Chat)
	if chats[0].Title != "Ana Paula" {
		t.Fatalf("conversa sem nome não foi nomeada: %+v", chats[0])
	}
}

func TestPictureChangeDropsCachedPhotoAndEmits(t *testing.T) {
	p, emitter := newTestProvider(t, &fakeClient{})
	receive(t, p)
	path, _ := p.chats.Avatars().Save(anaChat.ID, []byte("jpeg"))

	p.OnPictureChanged(anaChat.ID)

	if p.chats.Avatars().Find(anaChat.ID) != "" || path == "" {
		t.Fatal("foto trocada precisa sair do cache")
	}
	last, _ := emitter.LastNamed("whatsapp.chat")
	if last.Data.(domain.Chat).AvatarPath != "" {
		t.Fatalf("evento ainda aponta a foto velha: %+v", last.Data)
	}
}

func TestSendMediaGoesThroughClient(t *testing.T) {
	client := &fakeClient{sent: chat.SentMessage{ID: "S9", Timestamp: 9, SenderID: me.ID, ChatKind: domain.ChatKindDirect}}
	p, _ := connectedProvider(t, client)
	file := writeTempFile(t, []byte("%PDF"))

	got := call(t, p, "messages.sendMedia", `{"chatId":"`+anaChat.ID+`","path":"`+file+`","kind":"document","mime":"application/pdf"}`).(domain.Message)

	if client.lastMedia.Media.Kind != domain.MediaKindDocument || got.ID != "S9" || got.Media.Path == "" {
		t.Fatalf("envio de arquivo inesperado: %+v", got)
	}
}

func writeTempFile(t *testing.T, data []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "nota.pdf")
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatalf("erro ao gravar arquivo: %v", err)
	}
	return filepath.ToSlash(path)
}

func TestPresenceSetIsRememberedEvenDisconnected(t *testing.T) {
	client := &fakeClient{}
	p, _ := newTestProvider(t, client)

	call(t, p, "presence.set", `{"available":true}`)
	afterAvailable := client.isAvailable()
	call(t, p, "presence.set", `{"available":false}`)

	if !afterAvailable || client.isAvailable() {
		t.Fatalf("presença não seguiu o pedido: depois de disponível %v, depois de ausente %v", afterAvailable, client.isAvailable())
	}
}

// Conversa gravada pelo LID antes de o par ser conhecido entra na do telefone ao abrir, com os
// dados de download junto.
func TestMergeAliasedChatsJoinsLIDIntoPhone(t *testing.T) {
	const lid = "208000000000001@lid"
	client := &fakeClient{aliases: map[string]string{lid: anaChat.ID}}
	p, _ := newTestProvider(t, client)
	receive(t, p)
	lidChat := history.ChatInfo{ID: lid, Title: "Ana", Kind: domain.ChatKindDirect}
	p.OnMessage(lidChat, domain.Message{ID: "R2", ChatID: lid, SenderID: lid, Timestamp: 2000, Text: "oi R2"})

	p.MergeAliasedChats(context.Background())
	chats := call(t, p, "chats.list", "").([]domain.Chat)

	if len(chats) != 1 || chats[0].ID != anaChat.ID || chats[0].Unread != 2 || chats[0].LastMessage.ID != "R2" {
		t.Fatalf("esperava só a conversa do telefone com as duas mensagens: %+v", chats)
	}
	if len(client.moved) != 1 || client.moved[0] != [2]string{lid, anaChat.ID} {
		t.Fatalf("dados de download não foram movidos: %v", client.moved)
	}
}

func TestChatReadOnAnotherDeviceClearsUnread(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})
	receive(t, p)

	p.OnChatRead(anaChat.ID)
	chats := call(t, p, "chats.list", "").([]domain.Chat)

	if len(chats) != 1 || chats[0].Unread != 0 {
		t.Fatalf("esperava a conversa zerada: %+v", chats)
	}
}
