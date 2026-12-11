package telegram

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

var (
	me      = &domain.Account{ID: "user:1", Name: "Eu"}
	anaInfo = history.ChatInfo{ID: "user:5", Title: "Ana Souza", Kind: domain.ChatKindDirect}
)

func newTestProvider(t *testing.T, client *fakeClient) (*TelegramProvider, *testkit.RecordingEmitter) {
	t.Helper()
	chats, emitter := testkit.NewChatService(t, "telegram")
	p := newTelegramProvider(client, chats, emitter)
	t.Cleanup(p.waitBackground)
	return p, emitter
}

func connectedProvider(t *testing.T, client *fakeClient) (*TelegramProvider, *testkit.RecordingEmitter) {
	t.Helper()
	client.hasSession = true
	client.authorized = me
	p, emitter := newTestProvider(t, client)
	call(t, p, "connect", "")
	p.waitBackground()
	return p, emitter
}

func call(t *testing.T, p *TelegramProvider, method, params string) any {
	t.Helper()
	result, err := p.Handle(context.Background(), method, json.RawMessage(params))
	if err != nil {
		t.Fatalf("%s falhou: %v", method, err)
	}
	return result
}

func callErr(p *TelegramProvider, method, params string) error {
	_, err := p.Handle(context.Background(), method, json.RawMessage(params))
	return err
}

func state(t *testing.T, p *TelegramProvider) domain.ProviderState {
	t.Helper()
	return call(t, p, "status", "").(domain.ProviderStatus).State
}

func textMessage(id string, ts int64) domain.Message {
	return domain.Message{ID: id, ChatID: anaInfo.ID, SenderID: anaInfo.ID, SenderName: "Ana Souza", Timestamp: ts, Text: "msg " + id}
}

func TestNameIsTelegram(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	if p.Name() != "telegram" {
		t.Fatalf("nome inesperado: %s", p.Name())
	}
}

func TestStatusStartsDisconnectedWithoutTouchingNetwork(t *testing.T) {
	client := &fakeClient{}
	p, _ := newTestProvider(t, client)

	if state(t, p) != domain.StateDisconnected || client.starts != 0 {
		t.Fatalf("status inicial inesperado, starts %d", client.starts)
	}
}

func TestConnectWithoutSessionAsksForLogin(t *testing.T) {
	client := &fakeClient{}
	p, _ := newTestProvider(t, client)

	err := callErr(p, "connect", "")

	testkit.AssertCode(t, err, protocol.CodeAuthRequired)
	if client.starts != 0 || state(t, p) != domain.StateDisconnected {
		t.Fatalf("não devia conectar sem sessão: starts %d", client.starts)
	}
}

func TestConnectWithAuthorizedSessionConnectsAndSyncsDialogs(t *testing.T) {
	last := textMessage("70", 7000)
	client := &fakeClient{dialogs: []Dialog{{Chat: anaInfo, Unread: 2, LastMessage: &last}}}

	p, emitter := connectedProvider(t, client)

	status := call(t, p, "status", "").(domain.ProviderStatus)
	if status.State != domain.StateConnected || status.Account.ID != me.ID {
		t.Fatalf("status inesperado: %+v", status)
	}
	chats := call(t, p, "chats.list", "").([]domain.Chat)
	if len(chats) != 1 || chats[0].Unread != 2 || chats[0].LastMessage.ID != "70" {
		t.Fatalf("diálogos não sincronizados: %+v", chats)
	}
	if _, found := emitter.LastNamed("telegram.chat"); !found {
		t.Fatal("sincronização precisa emitir telegram.chat")
	}
}

func TestConnectWithExpiredSessionAsksForLogin(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{hasSession: true})

	err := callErr(p, "connect", "")

	testkit.AssertCode(t, err, protocol.CodeAuthRequired)
	if state(t, p) != domain.StateDisconnected {
		t.Fatal("sessão expirada volta para disconnected")
	}
}

func TestConnectFailureGoesBackToDisconnected(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{hasSession: true, startErr: errors.New("sem rede")})

	err := callErr(p, "connect", "")

	testkit.AssertCode(t, err, protocol.CodeInternal)
	if state(t, p) != domain.StateDisconnected {
		t.Fatal("falha de conexão volta para disconnected")
	}
}

func TestConnectPropagatesProtocolErrorFromClient(t *testing.T) {
	missing := protocol.NewError(protocol.CodeAuthRequired, "Configure o Telegram.")
	p, _ := newTestProvider(t, &fakeClient{hasSession: true, startErr: missing})

	testkit.AssertCode(t, callErr(p, "connect", ""), protocol.CodeAuthRequired)
}

func TestLoginPhoneRequiresPhone(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	testkit.AssertCode(t, callErr(p, "login.phone", `{"phone":" "}`), protocol.CodeInvalidRequest)
}

func TestLoginPhoneStartsClientAndAsksForCode(t *testing.T) {
	client := &fakeClient{}
	p, _ := newTestProvider(t, client)

	got := call(t, p, "login.phone", `{"phone":"+5511999999999"}`).(domain.ProviderStatus)

	if got.State != domain.StateCodeRequired || client.starts != 1 || client.lastPhone != "+5511999999999" {
		t.Fatalf("login.phone inesperado: %+v starts %d phone %s", got, client.starts, client.lastPhone)
	}
}

func TestLoginPhoneInvalidNumber(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{sendCodeErr: fmt.Errorf("rpc: %w", ErrInvalidPhone)})

	err := callErr(p, "login.phone", `{"phone":"123"}`)

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
	if state(t, p) != domain.StateDisconnected {
		t.Fatal("telefone inválido volta para disconnected")
	}
}

func TestLoginCodeBeforePhoneAsksForPhone(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	testkit.AssertCode(t, callErr(p, "login.code", `{"code":"12345"}`), protocol.CodeAuthRequired)
}

func TestLoginCodeConnects(t *testing.T) {
	client := &fakeClient{}
	p, _ := newTestProvider(t, client)
	call(t, p, "login.phone", `{"phone":"+5511999999999"}`)

	got := call(t, p, "login.code", `{"code":"12345"}`).(domain.ProviderStatus)

	if got.State != domain.StateConnected || got.Account.ID != me.ID {
		t.Fatalf("login.code inesperado: %+v", got)
	}
	if client.lastSignIn != [3]string{"+5511999999999", "12345", "hash-1"} {
		t.Fatalf("sign in recebeu %v", client.lastSignIn)
	}
}

func TestLoginCodeInvalidKeepsWaitingForCode(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{signInErr: fmt.Errorf("rpc: %w", ErrInvalidCode)})
	call(t, p, "login.phone", `{"phone":"+5511999999999"}`)

	err := callErr(p, "login.code", `{"code":"0"}`)

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
	if state(t, p) != domain.StateCodeRequired {
		t.Fatal("código errado mantém code_required")
	}
}

func TestLoginCodeForUnregisteredPhone(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{signInErr: ErrSignUpRequired})
	call(t, p, "login.phone", `{"phone":"+5511999999999"}`)

	testkit.AssertCode(t, callErr(p, "login.code", `{"code":"1"}`), protocol.CodeInvalidRequest)
}

func TestLoginWithTwoStepVerification(t *testing.T) {
	client := &fakeClient{signInErr: ErrPasswordNeeded}
	p, _ := newTestProvider(t, client)
	call(t, p, "login.phone", `{"phone":"+5511999999999"}`)

	afterCode := call(t, p, "login.code", `{"code":"12345"}`).(domain.ProviderStatus)
	afterPassword := call(t, p, "login.password", `{"password":"segredo"}`).(domain.ProviderStatus)

	if afterCode.State != domain.StatePasswordRequired || afterPassword.State != domain.StateConnected {
		t.Fatalf("fluxo 2FA inesperado: %+v → %+v", afterCode, afterPassword)
	}
	if client.lastPassword != "segredo" {
		t.Fatalf("senha recebida: %q", client.lastPassword)
	}
}

func TestLoginPasswordWrongKeepsWaitingForPassword(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{signInErr: ErrPasswordNeeded, passwordErr: ErrInvalidPassword})
	call(t, p, "login.phone", `{"phone":"+5511999999999"}`)
	call(t, p, "login.code", `{"code":"12345"}`)

	err := callErr(p, "login.password", `{"password":"errada"}`)

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
	if state(t, p) != domain.StatePasswordRequired {
		t.Fatal("senha errada mantém password_required")
	}
}

func TestLoginPasswordBeforeCodeAsksForCode(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	testkit.AssertCode(t, callErr(p, "login.password", `{"password":"x"}`), protocol.CodeAuthRequired)
}

func TestSendAndMarkReadUseSharedHandlers(t *testing.T) {
	client := &fakeClient{sent: chat.SentMessage{ID: "90", Timestamp: 9000, SenderID: me.ID, ChatKind: domain.ChatKindDirect}}
	p, _ := connectedProvider(t, client)
	p.OnMessage(anaInfo, textMessage("80", 8000))

	sent := call(t, p, "messages.send", `{"chatId":"user:5","text":"oi","replyToId":"80"}`).(domain.Message)
	call(t, p, "messages.markRead", `{"chatId":"user:5","messageId":"80"}`)

	if sent.ID != "90" || !sent.FromMe || sent.SenderName != "Eu" || sent.ReplyTo.ID != "80" {
		t.Fatalf("mensagem enviada inesperada: %+v", sent)
	}
	if client.lastRead.ID != "80" {
		t.Fatalf("leitura não enviada: %+v", client.lastRead)
	}
}

func TestSendRequiresConnection(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	testkit.AssertCode(t, callErr(p, "messages.send", `{"chatId":"user:5","text":"oi"}`), protocol.CodeNotConnected)
}

func TestMessagesListBackfillsFromServerWhenLocalPageIsShort(t *testing.T) {
	client := &fakeClient{history: []domain.Message{textMessage("8", 800), textMessage("9", 900)}}
	p, _ := connectedProvider(t, client)
	p.OnMessage(anaInfo, textMessage("10", 1000))

	got := call(t, p, "messages.list", `{"chatId":"user:5","limit":5}`).([]domain.Message)

	if len(got) != 3 || got[0].ID != "8" || got[2].ID != "10" {
		t.Fatalf("página inesperada: %+v", got)
	}
	if client.lastFetch != [2]string{"user:5", "10"} || client.lastFetchSize != 4 {
		t.Fatalf("busca no servidor inesperada: %v, %d", client.lastFetch, client.lastFetchSize)
	}
}

func TestMessagesListBackfillStartsFromBefore(t *testing.T) {
	client := &fakeClient{}
	p, _ := connectedProvider(t, client)
	p.OnMessage(anaInfo, textMessage("10", 1000))

	call(t, p, "messages.list", `{"chatId":"user:5","before":"10"}`)

	if client.lastFetch != [2]string{"user:5", "10"} || client.lastFetchSize != 50 {
		t.Fatalf("busca no servidor inesperada: %v, %d", client.lastFetch, client.lastFetchSize)
	}
}

func TestMessagesListOfflineUsesOnlyLocalHistory(t *testing.T) {
	client := &fakeClient{history: []domain.Message{textMessage("8", 800)}}
	p, _ := newTestProvider(t, client)
	p.OnMessage(anaInfo, textMessage("10", 1000))

	got := call(t, p, "messages.list", `{"chatId":"user:5"}`).([]domain.Message)

	if len(got) != 1 || client.lastFetch != [2]string{} {
		t.Fatalf("offline não busca no servidor: %+v %v", got, client.lastFetch)
	}
}

func TestMessagesListKeepsLocalPageWhenServerFails(t *testing.T) {
	client := &fakeClient{historyErr: errors.New("timeout")}
	p, _ := connectedProvider(t, client)
	p.OnMessage(anaInfo, textMessage("10", 1000))

	got := call(t, p, "messages.list", `{"chatId":"user:5"}`).([]domain.Message)

	if len(got) != 1 {
		t.Fatalf("página local precisa voltar: %+v", got)
	}
}

func TestMessagesListValidatesBeforeTouchingServer(t *testing.T) {
	p, _ := connectedProvider(t, &fakeClient{})

	testkit.AssertCode(t, callErr(p, "messages.list", `{}`), protocol.CodeInvalidRequest)
}

func TestIncomingMessageIsStoredAndEmitted(t *testing.T) {
	p, emitter := connectedProvider(t, &fakeClient{})

	p.OnMessage(anaInfo, textMessage("10", 1000))

	event, found := emitter.LastNamed("telegram.message")
	if !found || event.Data.(domain.Message).ID != "10" {
		t.Fatalf("evento de mensagem ausente: %+v", event)
	}
}

func TestStoppedClientMeansDisconnected(t *testing.T) {
	p, _ := connectedProvider(t, &fakeClient{})

	p.OnStopped(errors.New("conexão perdida"))

	if state(t, p) != domain.StateDisconnected {
		t.Fatal("cliente parado precisa virar disconnected")
	}
}

func TestLogoutClearsEverything(t *testing.T) {
	client := &fakeClient{}
	p, _ := connectedProvider(t, client)
	p.OnMessage(anaInfo, textMessage("10", 1000))

	got := call(t, p, "logout", "").(domain.ProviderStatus)

	if got.State != domain.StateDisconnected || got.Account != nil || client.logouts != 1 {
		t.Fatalf("logout inesperado: %+v", got)
	}
	if chats := call(t, p, "chats.list", "").([]domain.Chat); len(chats) != 0 {
		t.Fatalf("histórico deveria sumir: %+v", chats)
	}
}

func TestUnknownMethod(t *testing.T) {
	p, _ := newTestProvider(t, &fakeClient{})

	testkit.AssertCode(t, callErr(p, "nada", ""), protocol.CodeUnknownMethod)
}

func TestCloseClosesClient(t *testing.T) {
	client := &fakeClient{}
	p, _ := newTestProvider(t, client)

	if err := p.Close(); err != nil || !client.closed {
		t.Fatalf("cliente não foi fechado: %v", err)
	}
}
