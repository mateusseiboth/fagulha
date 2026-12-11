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

// legacySchema is the history of the first release, already on the disk of real users.
const legacySchema = `
CREATE TABLE fagulha_chats (
	id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL,
	unread INTEGER NOT NULL DEFAULT 0, last_message_id TEXT NOT NULL DEFAULT '', last_timestamp INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE fagulha_messages (
	seq INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL, id TEXT NOT NULL, sender_id TEXT NOT NULL,
	sender_name TEXT NOT NULL, from_me INTEGER NOT NULL, timestamp INTEGER NOT NULL, text TEXT,
	reply_to_id TEXT, reply_to_text TEXT, media_kind TEXT, media_mime TEXT, media_file_name TEXT,
	UNIQUE (chat_id, id)
);
INSERT INTO fagulha_chats (id, title, kind, unread, last_message_id, last_timestamp) VALUES ('c1', '', 'direct', 2, 'm1', 10);
INSERT INTO fagulha_messages (chat_id, id, sender_id, sender_name, from_me, timestamp, media_kind, media_mime)
VALUES ('c1', 'm1', 's1', 'Ana', 0, 10, 'image', 'image/jpeg');
`

func TestMigrateAddsColumnsKeepingLegacyData(t *testing.T) {
	db := testkit.NewDatabase(t)
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, legacySchema); err != nil {
		t.Fatalf("erro ao criar banco antigo: %v", err)
	}
	store := history.NewHistoryStore(db)

	if err := store.Migrate(ctx); err != nil {
		t.Fatalf("migração do banco antigo falhou: %v", err)
	}
	if err := store.Migrate(ctx); err != nil {
		t.Fatalf("segunda migração do banco antigo falhou: %v", err)
	}

	got, err := store.FindChat(ctx, "c1")
	if err != nil || got.Unread != 2 || got.LastMessage == nil || got.LastMessage.Media.Kind != domain.MediaKindImage {
		t.Fatalf("dados antigos perdidos: %+v (%v)", got, err)
	}
	if err := store.SetMediaPath(ctx, "c1", "m1", "/m/a.jpg"); err != nil {
		t.Fatalf("coluna nova inutilizável: %v", err)
	}
}

func TestSaveAndFindMessageKeepsExtendedMedia(t *testing.T) {
	store := newStore(t)
	want := message("c1", "m1", 10)
	want.Media = &domain.Media{
		Kind: domain.MediaKindVoice, Mime: "audio/ogg; codecs=opus", Size: 4096, DurationSeconds: 12,
		Width: 0, Height: 0, Thumbnail: "AAA=", Path: "/m/voz.ogg", Caption: "ouça",
	}
	saveMessages(t, store, want)

	got, err := store.FindMessage(context.Background(), "c1", "m1")

	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("mídia diferente\n got: %+v\nwant: %+v (%v)", got.Media, want.Media, err)
	}
}

func TestSaveMessageAgainKeepsDownloadedPathAndThumbnail(t *testing.T) {
	store := newStore(t)
	ctx := context.Background()
	first := message("c1", "m1", 10)
	first.Media = &domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg", Thumbnail: "AAA="}
	saveMessages(t, store, first)
	_ = store.SetMediaPath(ctx, "c1", "m1", "/m/a.jpg")
	again := first
	again.Media = &domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg"}

	saveMessages(t, store, again)
	got, _ := store.FindMessage(ctx, "c1", "m1")

	if got.Media.Path != "/m/a.jpg" || got.Media.Thumbnail != "AAA=" {
		t.Fatalf("nova entrega apagou o download: %+v", got.Media)
	}
}

func TestSetMediaPathOfUnknownMessageIsNotFound(t *testing.T) {
	store := newStore(t)

	err := store.SetMediaPath(context.Background(), "c1", "nada", "/x")

	if !errors.Is(err, history.ErrNotFound) {
		t.Fatalf("esperava ErrNotFound, veio %v", err)
	}
}

func TestFallbackTitleNeverReplacesRealTitle(t *testing.T) {
	store := newStore(t)
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Title: "Ana", Kind: domain.ChatKindDirect})
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Title: "+55 11 98888-8888", IsFallbackTitle: true, Kind: domain.ChatKindDirect})

	assertTitle(t, store, "Ana")
}

func TestRealTitleReplacesFallbackAndFallbackReplacesEmpty(t *testing.T) {
	store := newStore(t)
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Kind: domain.ChatKindDirect})
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Title: "+55 11 98888-8888", IsFallbackTitle: true, Kind: domain.ChatKindDirect})
	assertTitle(t, store, "+55 11 98888-8888")

	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Title: "Ana", Kind: domain.ChatKindDirect})

	assertTitle(t, store, "Ana")
}

func TestListUntitledChatsReturnsEmptyAndFallbackTitles(t *testing.T) {
	store := newStore(t)
	mustSaveChat(t, store, history.ChatInfo{ID: "vazio", Kind: domain.ChatKindDirect})
	mustSaveChat(t, store, history.ChatInfo{ID: "numero", Title: "+55", IsFallbackTitle: true, Kind: domain.ChatKindDirect})
	mustSaveChat(t, store, history.ChatInfo{ID: "nome", Title: "Ana", Kind: domain.ChatKindDirect})

	got, err := store.ListUntitledChats(context.Background())

	want := []history.ChatInfo{
		{ID: "numero", Title: "+55", IsFallbackTitle: true, Kind: domain.ChatKindDirect},
		{ID: "vazio", Kind: domain.ChatKindDirect},
	}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("chats sem nome inesperados: %+v (%v)", got, err)
	}
}

func TestRenameChatReportsChangeOnlyWhenTitleImproves(t *testing.T) {
	store := newStore(t)
	ctx := context.Background()
	mustSaveChat(t, store, history.ChatInfo{ID: "c1", Kind: domain.ChatKindDirect})

	changed, err := store.RenameChat(ctx, history.ChatInfo{ID: "c1", Title: "Ana"})
	if err != nil || !changed {
		t.Fatalf("nome novo precisa ser gravado: %v (%v)", changed, err)
	}
	changed, _ = store.RenameChat(ctx, history.ChatInfo{ID: "c1", Title: "Ana"})
	if changed {
		t.Fatal("mesmo nome não é mudança")
	}
	changed, _ = store.RenameChat(ctx, history.ChatInfo{ID: "c1", Title: "+55", IsFallbackTitle: true})
	if changed {
		t.Fatal("número não substitui nome")
	}
	assertTitle(t, store, "Ana")
}

func TestRenameUnknownChatIsNotFound(t *testing.T) {
	store := newStore(t)

	_, err := store.RenameChat(context.Background(), history.ChatInfo{ID: "nada", Title: "Ana"})

	if !errors.Is(err, history.ErrNotFound) {
		t.Fatalf("esperava ErrNotFound, veio %v", err)
	}
}

func assertTitle(t *testing.T, store *history.HistoryStore, want string) {
	t.Helper()
	got, err := store.FindChat(context.Background(), "c1")
	if err != nil || got.Title != want {
		t.Fatalf("título %q, esperava %q (%v)", got.Title, want, err)
	}
}
