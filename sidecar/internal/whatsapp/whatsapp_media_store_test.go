package whatsapp

import (
	"context"
	"errors"
	"testing"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

func openMediaStore(t *testing.T) *mediaStore {
	t.Helper()
	store := newMediaStore(testkit.NewDatabase(t))
	if err := store.Migrate(context.Background()); err != nil {
		t.Fatalf("erro ao migrar: %v", err)
	}
	if err := store.Migrate(context.Background()); err != nil {
		t.Fatalf("segunda migração falhou: %v", err)
	}
	return store
}

func TestMediaStoreKeepsOnlyTheMediaPart(t *testing.T) {
	store := openMediaStore(t)
	ctx := context.Background()
	msg := &waE2E.Message{ImageMessage: &waE2E.ImageMessage{
		DirectPath: proto.String("/v/a"), Caption: proto.String("x"),
		ContextInfo: &waE2E.ContextInfo{StanzaID: proto.String("Q")},
	}}

	if err := store.Save(ctx, "c1", "m1", msg); err != nil {
		t.Fatalf("erro ao salvar: %v", err)
	}
	got, err := store.Find(ctx, "c1", "m1")

	if err != nil || got.GetImageMessage().GetDirectPath() != "/v/a" || got.GetImageMessage().GetContextInfo() != nil {
		t.Fatalf("dados de download inesperados: %v (%v)", got, err)
	}
}

func TestMediaStoreIgnoresTextAndMissesUnknown(t *testing.T) {
	store := openMediaStore(t)
	ctx := context.Background()

	_ = store.Save(ctx, "c1", "t1", &waE2E.Message{Conversation: proto.String("oi")})
	_, errText := store.Find(ctx, "c1", "t1")
	_, errMissing := store.Find(ctx, "c1", "nada")

	if !errors.Is(errText, errNoMediaSource) || !errors.Is(errMissing, errNoMediaSource) {
		t.Fatalf("esperava errNoMediaSource: %v / %v", errText, errMissing)
	}
}

func TestMediaStoreClear(t *testing.T) {
	store := openMediaStore(t)
	ctx := context.Background()
	_ = store.Save(ctx, "c1", "m1", &waE2E.Message{AudioMessage: &waE2E.AudioMessage{DirectPath: proto.String("/v")}})

	if err := store.Clear(ctx); err != nil {
		t.Fatalf("erro ao limpar: %v", err)
	}

	if _, err := store.Find(ctx, "c1", "m1"); !errors.Is(err, errNoMediaSource) {
		t.Fatalf("limpeza não apagou: %v", err)
	}
}
