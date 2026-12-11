package telegram

import (
	"context"
	"errors"
	"testing"

	"github.com/gotd/td/session"

	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

func newSessionStore(t *testing.T) *sessionStore {
	t.Helper()
	store := newSessionStoreFromDB(testkit.NewDatabase(t))
	if err := store.Migrate(context.Background()); err != nil {
		t.Fatalf("erro ao migrar: %v", err)
	}
	return store
}

func TestSessionStoreStartsEmpty(t *testing.T) {
	store := newSessionStore(t)
	ctx := context.Background()

	_, err := store.LoadSession(ctx)
	has, hasErr := store.HasSession(ctx)

	if !errors.Is(err, session.ErrNotFound) || has || hasErr != nil {
		t.Fatalf("esperava sessão vazia: %v %v %v", err, has, hasErr)
	}
}

func TestSessionStoreKeepsLatestData(t *testing.T) {
	store := newSessionStore(t)
	ctx := context.Background()

	_ = store.StoreSession(ctx, []byte("v1"))
	_ = store.StoreSession(ctx, []byte("v2"))
	got, err := store.LoadSession(ctx)
	has, _ := store.HasSession(ctx)

	if err != nil || string(got) != "v2" || !has {
		t.Fatalf("sessão inesperada: %q %v", got, err)
	}
}

func TestSessionStoreClear(t *testing.T) {
	store := newSessionStore(t)
	ctx := context.Background()
	_ = store.StoreSession(ctx, []byte("v1"))

	if err := store.Clear(ctx); err != nil {
		t.Fatalf("erro ao limpar: %v", err)
	}

	if _, err := store.LoadSession(ctx); !errors.Is(err, session.ErrNotFound) {
		t.Fatalf("sessão deveria sumir: %v", err)
	}
}
