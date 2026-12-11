package files_test

import (
	"os"
	"testing"
	"time"

	"github.com/mateusseiboth/fagulha/sidecar/internal/files"
)

type fakeClock struct{ now time.Time }

func (c *fakeClock) Now() time.Time { return c.now }

func newAvatarStore(t *testing.T) (*files.AvatarStore, *fakeClock, files.Layout) {
	t.Helper()
	layout := files.NewLayout(t.TempDir())
	clock := &fakeClock{now: time.Now()}
	return files.NewAvatarStore(layout, clock.Now), clock, layout
}

func TestAvatarStoreSavesAndFindsPhoto(t *testing.T) {
	store, _, layout := newAvatarStore(t)

	path, err := store.Save("c1", []byte("jpeg"))

	if err != nil || path != layout.AvatarPath("c1") {
		t.Fatalf("foto não salva: %q (%v)", path, err)
	}
	if store.Find("c1") != path || !store.IsFresh("c1") {
		t.Fatal("foto salva precisa ser encontrada e estar válida")
	}
}

func TestAvatarStoreRemembersMissingPhotoWithoutPath(t *testing.T) {
	store, _, _ := newAvatarStore(t)

	path, err := store.Save("c1", nil)

	if err != nil || path != "" || store.Find("c1") != "" {
		t.Fatalf("contato sem foto não tem caminho: %q (%v)", path, err)
	}
	if !store.IsFresh("c1") {
		t.Fatal("a ausência de foto também fica em cache")
	}
}

func TestAvatarStoreExpiresAfterOneDay(t *testing.T) {
	store, clock, _ := newAvatarStore(t)
	_, _ = store.Save("c1", []byte("jpeg"))

	clock.now = clock.now.Add(25 * time.Hour)

	if store.IsFresh("c1") {
		t.Fatal("cache de foto vale 24 h")
	}
	if store.Find("c1") == "" {
		t.Fatal("foto vencida ainda serve até ser trocada")
	}
}

func TestAvatarStoreForgetRemovesPhoto(t *testing.T) {
	store, _, layout := newAvatarStore(t)
	_, _ = store.Save("c1", []byte("jpeg"))

	if err := store.Forget("c1"); err != nil {
		t.Fatalf("erro ao esquecer foto: %v", err)
	}

	if _, err := os.Stat(layout.AvatarPath("c1")); !os.IsNotExist(err) || store.IsFresh("c1") {
		t.Fatal("foto esquecida não pode ficar no disco")
	}
	if err := store.Forget("c1"); err != nil {
		t.Fatalf("esquecer foto que não existe não é erro: %v", err)
	}
}
