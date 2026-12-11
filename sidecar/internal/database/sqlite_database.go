// Package database opens the per-provider SQLite file with the pure Go driver (no CGO).
package database

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite" // registers the "sqlite" driver
)

// DriverName is the database/sql driver registered by modernc.org/sqlite.
const DriverName = "sqlite"

var pragmas = []string{"foreign_keys(1)", "busy_timeout(5000)", "journal_mode(WAL)", "synchronous(NORMAL)"}

// Open creates the parent folder (private to the user) and opens the database with the pragmas
// applied on every pooled connection.
func Open(ctx context.Context, path string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("erro ao criar pasta de dados: %w", err)
	}
	db, err := sql.Open(DriverName, buildDSN(path))
	if err != nil {
		return nil, fmt.Errorf("erro ao abrir banco %s: %w", path, err)
	}
	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("erro ao conectar no banco %s: %w", path, err)
	}
	return db, nil
}

// buildDSN uses a plain file name instead of a "file:" URI so Windows paths (drive letters, spaces,
// accents) reach SQLite untouched; the driver strips the query before opening.
func buildDSN(path string) string {
	query := url.Values{"_pragma": pragmas}
	return path + "?" + query.Encode()
}
