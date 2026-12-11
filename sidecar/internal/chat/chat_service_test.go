package chat_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

func newService(t *testing.T) (*chat.ChatService, *testkit.RecordingEmitter) {
	t.Helper()
	return testkit.NewChatService(t, "whatsapp")
}

var direct = history.ChatInfo{ID: "c1", Title: "Ana", Kind: domain.ChatKindDirect}

func incoming(id string, ts int64) domain.Message {
	return domain.Message{ID: id, ChatID: "c1", SenderID: "s1", SenderName: "Ana", Timestamp: ts, Text: "oi"}
}

func TestReceiveMessageSavesCountsUnreadAndEmits(t *testing.T) {
	service, emitter := newService(t)
	ctx := context.Background()

	if err := service.ReceiveMessage(ctx, direct, incoming("m1", 10)); err != nil {
		t.Fatalf("erro ao receber: %v", err)
	}

	chats, _ := service.ListChats(ctx)
	if len(chats) != 1 || chats[0].Unread != 1 || chats[0].LastMessage.ID != "m1" {
		t.Fatalf("chat inesperado: %+v", chats)
	}
	assertNames(t, emitter.Names(), "whatsapp.message", "whatsapp.chat")
	if got, _ := emitter.LastNamed("whatsapp.chat"); got.Data.(domain.Chat).Unread != 1 {
		t.Fatalf("evento de chat sem não lidas: %+v", got)
	}
}

func TestReceiveMessageFromMeDoesNotCountUnread(t *testing.T) {
	service, _ := newService(t)
	ctx := context.Background()
	mine := incoming("m1", 10)
	mine.FromMe = true

	_ = service.ReceiveMessage(ctx, direct, mine)

	chats, _ := service.ListChats(ctx)
	if chats[0].Unread != 0 {
		t.Fatalf("mensagem minha não conta como não lida: %d", chats[0].Unread)
	}
}

func TestReceiveMessageTwiceCountsOnce(t *testing.T) {
	service, _ := newService(t)
	ctx := context.Background()

	_ = service.ReceiveMessage(ctx, direct, incoming("m1", 10))
	_ = service.ReceiveMessage(ctx, direct, incoming("m1", 10))

	chats, _ := service.ListChats(ctx)
	if chats[0].Unread != 1 {
		t.Fatalf("mensagem repetida contou duas vezes: %d", chats[0].Unread)
	}
}

func TestRecordSentSavesWithoutUnreadAndEmitsOnlyChat(t *testing.T) {
	service, emitter := newService(t)
	ctx := context.Background()
	sent := incoming("m1", 10)
	sent.FromMe = true

	if err := service.RecordSent(ctx, direct, sent); err != nil {
		t.Fatalf("erro ao registrar: %v", err)
	}

	chats, _ := service.ListChats(ctx)
	if chats[0].Unread != 0 || chats[0].LastMessage.ID != "m1" {
		t.Fatalf("chat inesperado: %+v", chats[0])
	}
	assertNames(t, emitter.Names(), "whatsapp.chat")
}

func TestMarkReadResetsUnreadAndEmitsChat(t *testing.T) {
	service, emitter := newService(t)
	ctx := context.Background()
	_ = service.ReceiveMessage(ctx, direct, incoming("m1", 10))

	if err := service.MarkRead(ctx, "c1"); err != nil {
		t.Fatalf("erro ao marcar: %v", err)
	}

	if got, _ := emitter.LastNamed("whatsapp.chat"); got.Data.(domain.Chat).Unread != 0 {
		t.Fatalf("evento inesperado: %+v", got)
	}
}

func TestMarkReadOnUnknownChatIsNotFound(t *testing.T) {
	service, _ := newService(t)

	err := service.MarkRead(context.Background(), "nada")

	assertCode(t, err, protocol.CodeNotFound)
}

func TestImportChatStoresMessagesAndServerUnread(t *testing.T) {
	service, emitter := newService(t)
	ctx := context.Background()

	err := service.ImportChat(ctx, direct, 3, []domain.Message{incoming("m2", 20), incoming("m1", 10)})
	if err != nil {
		t.Fatalf("erro ao importar: %v", err)
	}

	chats, _ := service.ListChats(ctx)
	if chats[0].Unread != 3 || chats[0].LastMessage.ID != "m2" {
		t.Fatalf("chat inesperado: %+v", chats[0])
	}
	assertNames(t, emitter.Names(), "whatsapp.chat")
}

func TestListMessagesValidatesParams(t *testing.T) {
	service, _ := newService(t)
	ctx := context.Background()

	_, errMissingChat := service.ListMessages(ctx, chat.ListMessagesParams{})
	_, errNegative := service.ListMessages(ctx, chat.ListMessagesParams{ChatID: "c1", Limit: -1})
	_, errUnknownBefore := service.ListMessages(ctx, chat.ListMessagesParams{ChatID: "c1", Before: "nada"})

	assertCode(t, errMissingChat, protocol.CodeInvalidRequest)
	assertCode(t, errNegative, protocol.CodeInvalidRequest)
	assertCode(t, errUnknownBefore, protocol.CodeNotFound)
}

func TestListMessagesDefaultsToFiftyNewest(t *testing.T) {
	service, _ := newService(t)
	ctx := context.Background()
	for i := range 60 {
		_ = service.ReceiveMessage(ctx, direct, incoming(string(rune('A'+i)), int64(i)))
	}

	got, err := service.ListMessages(ctx, chat.ListMessagesParams{ChatID: "c1"})

	if err != nil || len(got) != 50 || got[49].Timestamp != 59 {
		t.Fatalf("esperava 50 mais novas, veio %d (%v)", len(got), err)
	}
}

func TestFindMessageTranslatesNotFound(t *testing.T) {
	service, _ := newService(t)

	_, err := service.FindMessage(context.Background(), "c1", "nada")

	assertCode(t, err, protocol.CodeNotFound)
}

func TestHandlersServeChatsAndMessagesLists(t *testing.T) {
	service, _ := newService(t)
	ctx := context.Background()
	_ = service.ReceiveMessage(ctx, direct, incoming("m1", 10))
	handlers := chat.NewChatHandlers(service)

	chats, errChats := handlers.Handle(ctx, "chats.list", nil)
	msgs, errMsgs := handlers.Handle(ctx, "messages.list", json.RawMessage(`{"chatId":"c1","limit":10}`))

	if errChats != nil || len(chats.([]domain.Chat)) != 1 {
		t.Fatalf("chats inesperados: %v (%v)", chats, errChats)
	}
	if errMsgs != nil || len(msgs.([]domain.Message)) != 1 {
		t.Fatalf("mensagens inesperadas: %v (%v)", msgs, errMsgs)
	}
}

func assertNames(t *testing.T, got []string, want ...string) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("eventos %v, esperava %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("eventos %v, esperava %v", got, want)
		}
	}
}

func assertCode(t *testing.T, err error, code protocol.Code) {
	t.Helper()
	testkit.AssertCode(t, err, code)
}

func TestSaveHistoryStoresOlderMessagesWithoutEventsNorUnread(t *testing.T) {
	service, emitter := newService(t)
	ctx := context.Background()
	_ = service.ReceiveMessage(ctx, direct, incoming("m9", 90))
	before := len(emitter.Names())

	if err := service.SaveHistory(ctx, []domain.Message{incoming("m1", 10), incoming("m2", 20)}); err != nil {
		t.Fatalf("erro ao salvar histórico: %v", err)
	}

	page, _ := service.ListMessages(ctx, chat.ListMessagesParams{ChatID: "c1"})
	chats, _ := service.ListChats(ctx)
	if len(page) != 3 || page[0].ID != "m1" || chats[0].LastMessage.ID != "m9" || chats[0].Unread != 1 {
		t.Fatalf("histórico inesperado: %+v / %+v", page, chats[0])
	}
	if len(emitter.Names()) != before {
		t.Fatalf("histórico antigo não gera evento: %v", emitter.Names())
	}
}

func TestRenameChatEmitsOnlyWhenTitleChanges(t *testing.T) {
	service, emitter := newService(t)
	ctx := context.Background()
	_ = service.ReceiveMessage(ctx, history.ChatInfo{ID: "c1", Kind: domain.ChatKindDirect}, incoming("m1", 10))
	before := len(emitter.Names())

	if err := service.RenameChat(ctx, history.ChatInfo{ID: "c1", Title: "Ana"}); err != nil {
		t.Fatalf("erro ao renomear: %v", err)
	}
	_ = service.RenameChat(ctx, history.ChatInfo{ID: "c1", Title: "Ana"})
	_ = service.RenameChat(ctx, history.ChatInfo{ID: "desconhecido", Title: "Bia"})

	names := emitter.Names()[before:]
	assertNames(t, names, "whatsapp.chat")
	if got, _ := emitter.LastNamed("whatsapp.chat"); got.Data.(domain.Chat).Title != "Ana" {
		t.Fatalf("evento sem o nome novo: %+v", got.Data)
	}
	chats, _ := service.ListChats(ctx)
	if len(chats) != 1 {
		t.Fatalf("renomear conversa desconhecida não cria conversa: %+v", chats)
	}
}

func TestRenameUntitledAsksOnlyForChatsWithoutName(t *testing.T) {
	service, emitter := newService(t)
	ctx := context.Background()
	_ = service.ImportChat(ctx, history.ChatInfo{ID: "sem", Kind: domain.ChatKindDirect}, 0, nil)
	_ = service.ImportChat(ctx, history.ChatInfo{ID: "com", Title: "Bia", Kind: domain.ChatKindDirect}, 0, nil)
	asked := []string{}

	err := service.RenameUntitled(ctx, func(_ context.Context, info history.ChatInfo) history.ChatInfo {
		asked = append(asked, info.ID)
		return history.ChatInfo{ID: info.ID, Title: "+55 11 98888-8888", IsFallbackTitle: true}
	})

	if err != nil || len(asked) != 1 || asked[0] != "sem" {
		t.Fatalf("só a conversa sem nome é renomeada: %v (%v)", asked, err)
	}
	if got, _ := emitter.LastNamed("whatsapp.chat"); got.Data.(domain.Chat).Title != "+55 11 98888-8888" {
		t.Fatalf("evento sem o nome novo: %+v", got.Data)
	}
}

func TestClearRemovesDownloadedFiles(t *testing.T) {
	service, _ := newService(t)
	path := service.Layout().MediaPath("c1", "m1", "a.txt")
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	_ = os.WriteFile(path, []byte("x"), 0o600)

	if err := service.Clear(context.Background()); err != nil {
		t.Fatalf("erro ao limpar: %v", err)
	}

	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("logout precisa apagar os arquivos baixados")
	}
}
