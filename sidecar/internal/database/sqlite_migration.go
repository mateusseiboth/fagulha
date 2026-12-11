package database

import (
	"context"
	"database/sql"
	"fmt"
	"log"
)

// AddColumnWhenMissing is the only schema change allowed on a table that already has user data:
// SQLite has no "ADD COLUMN IF NOT EXISTS", so the column is added only when the table lacks it.
// table, column and definition come from code, never from input.
func AddColumnWhenMissing(ctx context.Context, db *sql.DB, table, column, definition string) error {
	var count int
	const query = `SELECT COUNT(*) FROM pragma_table_info(?) WHERE name = ?`
	if err := db.QueryRowContext(ctx, query, table, column).Scan(&count); err != nil {
		return fmt.Errorf("erro ao ler colunas de %s: %w", table, err)
	}
	if count > 0 {
		return nil
	}
	if _, err := db.ExecContext(ctx, "ALTER TABLE "+table+" ADD COLUMN "+column+" "+definition); err != nil {
		return fmt.Errorf("erro ao adicionar coluna %s.%s: %w", table, column, err)
	}
	log.Printf("[STORE] coluna %s.%s adicionada", table, column)
	return nil
}
