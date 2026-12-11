package telegram

import (
	"context"
	"errors"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

func newPeerStore(t *testing.T) *peerStore {
	t.Helper()
	store := newPeerStoreFromDB(testkit.NewDatabase(t))
	if err := store.Migrate(context.Background()); err != nil {
		t.Fatalf("erro ao migrar: %v", err)
	}
	return store
}

func TestPeerStoreSavesAndFinds(t *testing.T) {
	store := newPeerStore(t)
	ctx := context.Background()
	want := peerRecord{ChatID: "channel:9", Kind: domain.ChatKindGroup, AccessHash: 42, PhotoID: 77}

	_ = store.Save(ctx, peerRecord{ChatID: "channel:9", Kind: domain.ChatKindChannel, AccessHash: 1})
	if err := store.Save(ctx, want); err != nil {
		t.Fatalf("erro ao salvar: %v", err)
	}
	got, err := store.Find(ctx, "channel:9")

	if err != nil || got != want {
		t.Fatalf("peer inesperado: %+v (%v)", got, err)
	}
}

func TestPeerStoreUnknownChat(t *testing.T) {
	store := newPeerStore(t)

	_, err := store.Find(context.Background(), "user:1")

	if !errors.Is(err, ErrUnknownChat) {
		t.Fatalf("esperava ErrUnknownChat, veio %v", err)
	}
}

func TestPeerStoreClear(t *testing.T) {
	store := newPeerStore(t)
	ctx := context.Background()
	_ = store.Save(ctx, peerRecord{ChatID: "user:1", Kind: domain.ChatKindDirect, AccessHash: 7})

	_ = store.Clear(ctx)

	if _, err := store.Find(ctx, "user:1"); !errors.Is(err, ErrUnknownChat) {
		t.Fatalf("peer deveria sumir: %v", err)
	}
}

func TestPeerStoreMigratesLegacyTableKeepingPeers(t *testing.T) {
	db := testkit.NewDatabase(t)
	ctx := context.Background()
	_, _ = db.ExecContext(ctx, `CREATE TABLE fagulha_telegram_peers (
	chat_id TEXT PRIMARY KEY, kind TEXT NOT NULL, access_hash INTEGER NOT NULL);
INSERT INTO fagulha_telegram_peers VALUES ('user:5', 'direct', 55)`)
	store := newPeerStoreFromDB(db)

	if err := store.Migrate(ctx); err != nil {
		t.Fatalf("migração do banco antigo falhou: %v", err)
	}

	got, err := store.Find(ctx, "user:5")
	if err != nil || got != (peerRecord{ChatID: "user:5", Kind: domain.ChatKindDirect, AccessHash: 55}) {
		t.Fatalf("contato antigo perdido: %+v (%v)", got, err)
	}
}
