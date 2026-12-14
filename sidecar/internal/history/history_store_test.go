package history_test

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

func newStore(t *testing.T) *history.HistoryStore {
	t.Helper()
	return testkit.NewHistoryStore(t)
}

func message(chatID, id string, ts int64) domain.Message {
	return domain.Message{ID: id, ChatID: chatID, SenderID: "s", SenderName: "Ana", Timestamp: ts, Text: "t" + id}
}

func saveMessages(t *testing.T, store *history.HistoryStore, msgs ...domain.Message) {
	t.Helper()
	for _, m := range msgs {
		if err := store.SaveMessage(context.Background(), m); err != nil {
			t.Fatalf("erro ao salvar mensagem: %v", err)
		}
	}
}

func TestMigrateIsIdempotent(t *testing.T) {
	store := newStore(t)

	if err := store.Migrate(context.Background()); err != nil {
		t.Fatalf("segunda migração falhou: %v", err)
	}
}

func TestSaveAndFindMessageKeepsEveryField(t *testing.T) {
	store := newStore(t)
	want := domain.Message{
		ID: "m1", ChatID: "c1", SenderID: "s1", SenderName: "Ana", FromMe: true, Timestamp: 1234,
		Text:    "olá",
		ReplyTo: &domain.ReplyTo{ID: "m0", Text: "antes"},
		Media:   &domain.Media{Kind: domain.MediaKindDocument, Mime: "application/pdf", FileName: "a.pdf"},
	}
	saveMessages(t, store, want)

	got, err := store.FindMessage(context.Background(), "c1", "m1")

	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("mensagem diferente\n got: %+v\nwant: %+v\nerr: %v", got, want, err)
	}
}

func TestSaveMessageTwiceUpdatesInsteadOfDuplicating(t *testing.T) {
	store := newStore(t)
	first := message("c1", "m1", 10)
	second := first
	second.Text = "editada"
	saveMessages(t, store, first, second)

	got, err := store.ListMessages(context.Background(), "c1", "", 50)

	if err != nil || len(got) != 1 || got[0].Text != "editada" {
		t.Fatalf("esperava 1 mensagem editada, veio %+v (%v)", got, err)
	}
}

func TestFindMessageReturnsNotFound(t *testing.T) {
	store := newStore(t)

	_, err := store.FindMessage(context.Background(), "c1", "nada")

	if !errors.Is(err, history.ErrNotFound) {
		t.Fatalf("esperava ErrNotFound, veio %v", err)
	}
}

func TestListMessagesReturnsNewestPageOldestFirst(t *testing.T) {
	store := newStore(t)
	saveMessages(t, store, message("c1", "a", 1), message("c1", "b", 2), message("c1", "c", 3), message("c2", "x", 4))

	got, err := store.ListMessages(context.Background(), "c1", "", 2)

	assertIDs(t, got, err, "b", "c")
}

func TestListMessagesPagesBackwardsFromBefore(t *testing.T) {
	store := newStore(t)
	saveMessages(t, store, message("c1", "a", 1), message("c1", "b", 2), message("c1", "c", 3), message("c1", "d", 4))

	got, err := store.ListMessages(context.Background(), "c1", "c", 10)

	assertIDs(t, got, err, "a", "b")
}

func TestListMessagesBreaksTimestampTiesByInsertionOrder(t *testing.T) {
	store := newStore(t)
	saveMessages(t, store, message("c1", "a", 5), message("c1", "b", 5), message("c1", "c", 5))

	got, err := store.ListMessages(context.Background(), "c1", "c", 10)

	assertIDs(t, got, err, "a", "b")
}

func TestListMessagesRejectsUnknownBefore(t *testing.T) {
	store := newStore(t)

	_, err := store.ListMessages(context.Background(), "c1", "nada", 10)

	if !errors.Is(err, history.ErrNotFound) {
		t.Fatalf("esperava ErrNotFound, veio %v", err)
	}
}

func TestListMessagesReturnsEmptySliceNotNil(t *testing.T) {
	store := newStore(t)

	got, err := store.ListMessages(context.Background(), "c1", "", 10)

	if err != nil || got == nil || len(got) != 0 {
		t.Fatalf("esperava slice vazio, veio %#v (%v)", got, err)
	}
}

func TestSaveChatKeepsTitleWhenNewTitleIsEmpty(t *testing.T) {
	store := newStore(t)
	ctx := context.Background()
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Title: "Família", Kind: domain.ChatKindGroup})
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Kind: domain.ChatKindGroup})

	got, err := store.FindChat(ctx, "c1")

	if err != nil || got.Title != "Família" || got.Kind != domain.ChatKindGroup {
		t.Fatalf("chat inesperado: %+v (%v)", got, err)
	}
}

func TestTouchChatUpdatesLastMessageAndUnread(t *testing.T) {
	store := newStore(t)
	ctx := context.Background()
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Title: "Ana", Kind: domain.ChatKindDirect})
	latest := message("c1", "m2", 20)
	saveMessages(t, store, message("c1", "m1", 10), latest)

	mustTouch(t, store, "c1", "m2", 20, 1)
	mustTouch(t, store, "c1", "m1", 10, 1)
	got, err := store.FindChat(ctx, "c1")

	if err != nil || got.Unread != 2 || got.LastMessage == nil || !reflect.DeepEqual(*got.LastMessage, latest) {
		t.Fatalf("chat inesperado: %+v (%v)", got, err)
	}
}

func TestSetUnreadOverridesCounter(t *testing.T) {
	store := newStore(t)
	ctx := context.Background()
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Title: "Ana", Kind: domain.ChatKindDirect})
	mustTouch(t, store, "c1", "", 0, 5)

	if err := store.SetUnread(ctx, "c1", 0); err != nil {
		t.Fatalf("erro ao zerar: %v", err)
	}
	got, _ := store.FindChat(ctx, "c1")

	if got.Unread != 0 {
		t.Fatalf("esperava 0 não lidas, veio %d", got.Unread)
	}
}

func TestFindChatReturnsNotFound(t *testing.T) {
	store := newStore(t)

	_, err := store.FindChat(context.Background(), "nada")

	if !errors.Is(err, history.ErrNotFound) {
		t.Fatalf("esperava ErrNotFound, veio %v", err)
	}
}

func TestListChatsOrdersMostRecentFirst(t *testing.T) {
	store := newStore(t)
	for _, chat := range []history.ChatInfo{
		{ID: "antigo", Title: "A", Kind: domain.ChatKindDirect},
		{ID: "novo", Title: "N", Kind: domain.ChatKindGroup},
		{ID: "vazio", Title: "V", Kind: domain.ChatKindChannel},
	} {
		mustSaveChat(t, store, chat)
	}
	saveMessages(t, store, message("antigo", "m1", 10), message("novo", "m2", 20))
	mustTouch(t, store, "antigo", "m1", 10, 0)
	mustTouch(t, store, "novo", "m2", 20, 0)

	got, err := store.ListChats(context.Background())

	if err != nil || len(got) != 3 {
		t.Fatalf("esperava 3 chats, veio %+v (%v)", got, err)
	}
	if got[0].ID != "novo" || got[1].ID != "antigo" || got[2].ID != "vazio" {
		t.Fatalf("ordem inesperada: %s, %s, %s", got[0].ID, got[1].ID, got[2].ID)
	}
	if got[2].LastMessage != nil || got[0].LastMessage.ID != "m2" {
		t.Fatalf("última mensagem inesperada: %+v", got)
	}
}

func TestClearRemovesEverything(t *testing.T) {
	store := newStore(t)
	ctx := context.Background()
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Title: "A", Kind: domain.ChatKindDirect})
	saveMessages(t, store, message("c1", "m1", 1))

	if err := store.Clear(ctx); err != nil {
		t.Fatalf("erro ao limpar: %v", err)
	}
	chats, _ := store.ListChats(ctx)
	msgs, _ := store.ListMessages(ctx, "c1", "", 10)

	if len(chats) != 0 || len(msgs) != 0 {
		t.Fatalf("esperava tudo vazio, veio %d chats e %d mensagens", len(chats), len(msgs))
	}
}

func mustSaveChat(t *testing.T, store *history.HistoryStore, chat history.ChatInfo) {
	t.Helper()
	if err := store.SaveChat(context.Background(), chat); err != nil {
		t.Fatalf("erro ao salvar chat: %v", err)
	}
}

func mustTouch(t *testing.T, store *history.HistoryStore, chatID, messageID string, ts int64, unread int) {
	t.Helper()
	if err := store.TouchChat(context.Background(), chatID, messageID, ts, unread); err != nil {
		t.Fatalf("erro ao atualizar chat: %v", err)
	}
}

func assertIDs(t *testing.T, got []domain.Message, err error, want ...string) {
	t.Helper()
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	ids := make([]string, 0, len(got))
	for _, m := range got {
		ids = append(ids, m.ID)
	}
	if !reflect.DeepEqual(ids, want) {
		t.Fatalf("ids %v, esperava %v", ids, want)
	}
}

// O WhatsApp manda a mesma pessoa pelo telefone e pelo LID: a conversa do LID entra na do telefone.
func mergeDuplicatedChat(t *testing.T) *history.HistoryStore {
	t.Helper()
	store := newStore(t)
	ctx := context.Background()
	mustSaveChat(t, store, history.ChatInfo{ID: "fone", Title: "Mutter", Kind: domain.ChatKindDirect})
	mustSaveChat(t, store, history.ChatInfo{ID: "lid", Title: "Mutter", Kind: domain.ChatKindDirect})
	saveMessages(t, store, message("fone", "m1", 10), message("lid", "m1", 10), message("lid", "m2", 20))
	mustTouch(t, store, "fone", "m1", 10, 1)
	mustTouch(t, store, "lid", "m2", 20, 8)
	if _, err := store.SaveArchived(ctx, "lid", true); err != nil {
		t.Fatalf("erro ao arquivar: %v", err)
	}
	if err := store.MergeChat(ctx, "lid", "fone"); err != nil {
		t.Fatalf("erro ao juntar: %v", err)
	}
	return store
}

func TestMergeChatAddsUnreadAndKeepsNewestAndSettings(t *testing.T) {
	store := mergeDuplicatedChat(t)

	got, err := store.FindChat(context.Background(), "fone")

	if err != nil || got.Unread != 9 || got.LastMessage == nil || got.LastMessage.ID != "m2" || !got.Archived {
		t.Fatalf("chat juntado inesperado: %+v (%v)", got, err)
	}
}

func TestMergeChatMovesMessagesAndRemovesTheOldChat(t *testing.T) {
	store := mergeDuplicatedChat(t)
	ctx := context.Background()

	msgs, _ := store.ListMessages(ctx, "fone", "", 10)
	leftovers, _ := store.ListMessages(ctx, "lid", "", 10)
	_, lidErr := store.FindChat(ctx, "lid")

	if len(msgs) != 2 || len(leftovers) != 0 || !errors.Is(lidErr, history.ErrNotFound) {
		t.Fatalf("esperava 2 mensagens no telefone e nada no LID: %+v / %+v (%v)", msgs, leftovers, lidErr)
	}
}

func TestMergeChatRenamesWhenTargetDoesNotExist(t *testing.T) {
	store := newStore(t)
	ctx := context.Background()
	mustSaveChat(t, store, history.ChatInfo{ID: "lid", Title: "Reichsführer", Kind: domain.ChatKindDirect})
	saveMessages(t, store, message("lid", "m1", 10))
	mustTouch(t, store, "lid", "m1", 10, 2)

	if err := store.MergeChat(ctx, "lid", "fone"); err != nil {
		t.Fatalf("erro ao juntar: %v", err)
	}
	got, err := store.FindChat(ctx, "fone")

	if err != nil || got.Title != "Reichsführer" || got.Unread != 2 || got.LastMessage == nil || got.LastMessage.ChatID != "fone" {
		t.Fatalf("chat renomeado inesperado: %+v (%v)", got, err)
	}
}
