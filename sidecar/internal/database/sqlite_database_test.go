package database_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/database"
)

func TestOpenCreatesFolderAndFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "whatsapp", "fagulha.db")

	db, err := database.Open(context.Background(), path)
	if err != nil {
		t.Fatalf("erro ao abrir: %v", err)
	}
	defer func() { _ = db.Close() }()

	if _, err := os.Stat(path); err != nil {
		t.Fatalf("arquivo não criado: %v", err)
	}
}

func TestOpenEnablesForeignKeysAndWAL(t *testing.T) {
	db, err := database.Open(context.Background(), filepath.Join(t.TempDir(), "x.db"))
	if err != nil {
		t.Fatalf("erro ao abrir: %v", err)
	}
	defer func() { _ = db.Close() }()

	var foreignKeys int
	var journal string
	if err := db.QueryRow("PRAGMA foreign_keys").Scan(&foreignKeys); err != nil {
		t.Fatalf("erro no pragma: %v", err)
	}
	if err := db.QueryRow("PRAGMA journal_mode").Scan(&journal); err != nil {
		t.Fatalf("erro no pragma: %v", err)
	}
	if foreignKeys != 1 || journal != "wal" {
		t.Fatalf("pragmas inesperados: foreign_keys=%d journal=%s", foreignKeys, journal)
	}
}
