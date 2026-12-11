package files_test

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/files"
)

func TestLayoutPathsStayInsideProviderFolder(t *testing.T) {
	root := t.TempDir()
	layout := files.NewLayout(root)

	avatar := layout.AvatarPath("5511@s.whatsapp.net")
	media := layout.MediaPath("../../x@g.us", "../ABC", "../../a.pdf")

	if avatar != filepath.Join(root, "avatars", "5511_s.whatsapp.net.jpg") {
		t.Fatalf("avatar fora do lugar: %s", avatar)
	}
	if media != filepath.Join(root, "media", "_x_g.us", "_ABC-_a.pdf") {
		t.Fatalf("mídia fora do lugar: %s", media)
	}
}

func TestWriteFileCreatesFoldersAndReplacesAtomically(t *testing.T) {
	path := filepath.Join(t.TempDir(), "media", "c1", "m1-a.txt")

	writeText(t, path, "primeiro")
	writeText(t, path, "segundo")

	got, err := os.ReadFile(path)
	if err != nil || string(got) != "segundo" {
		t.Fatalf("conteúdo inesperado: %q (%v)", got, err)
	}
	entries, _ := os.ReadDir(filepath.Dir(path))
	if len(entries) != 1 {
		t.Fatalf("sobrou arquivo temporário: %v", entries)
	}
}

func TestWriteFileFailureLeavesNothingBehind(t *testing.T) {
	path := filepath.Join(t.TempDir(), "m1-a.txt")

	err := files.WriteFile(path, func(w io.Writer) error {
		_, _ = io.WriteString(w, "metade")
		return io.ErrUnexpectedEOF
	})

	if err == nil {
		t.Fatal("falha na escrita precisa voltar como erro")
	}
	entries, _ := os.ReadDir(filepath.Dir(path))
	if len(entries) != 0 {
		t.Fatalf("arquivo pela metade ficou no disco: %v", entries)
	}
}

func TestClearRemovesOnlyMediaAndAvatars(t *testing.T) {
	root := t.TempDir()
	layout := files.NewLayout(root)
	writeText(t, layout.AvatarPath("c1"), "a")
	writeText(t, layout.MediaPath("c1", "m1", "a.txt"), "m")
	writeText(t, filepath.Join(root, "fagulha.db"), "db")

	if err := layout.Clear(); err != nil {
		t.Fatalf("erro ao limpar: %v", err)
	}

	entries, _ := os.ReadDir(root)
	if len(entries) != 1 || entries[0].Name() != "fagulha.db" {
		t.Fatalf("limpeza apagou demais ou de menos: %v", entries)
	}
}

func writeText(t *testing.T, path, text string) {
	t.Helper()
	err := files.WriteFile(path, func(w io.Writer) error {
		_, err := io.Copy(w, strings.NewReader(text))
		return err
	})
	if err != nil {
		t.Fatalf("erro ao gravar %s: %v", path, err)
	}
}
