package database_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/database"
)

func TestAddColumnWhenMissingIsAdditiveAndIdempotent(t *testing.T) {
	ctx := context.Background()
	db, err := database.Open(ctx, filepath.Join(t.TempDir(), "x.db"))
	if err != nil {
		t.Fatalf("erro ao abrir: %v", err)
	}
	defer func() { _ = db.Close() }()
	_, _ = db.ExecContext(ctx, `CREATE TABLE t (id TEXT PRIMARY KEY); INSERT INTO t (id) VALUES ('a')`)

	for range 2 {
		if err := database.AddColumnWhenMissing(ctx, db, "t", "photo_id", "INTEGER NOT NULL DEFAULT 0"); err != nil {
			t.Fatalf("erro ao adicionar coluna: %v", err)
		}
	}

	var id string
	var photo int
	if err := db.QueryRowContext(ctx, `SELECT id, photo_id FROM t`).Scan(&id, &photo); err != nil || id != "a" || photo != 0 {
		t.Fatalf("linha antiga perdida ou coluna sem padrão: %s %d (%v)", id, photo, err)
	}
}
