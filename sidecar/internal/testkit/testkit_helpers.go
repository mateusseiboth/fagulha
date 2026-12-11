// Package testkit has the fakes shared by the provider tests. It is imported only from _test files.
package testkit

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/database"
	"github.com/mateusseiboth/fagulha/sidecar/internal/files"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

type Event struct {
	Name string
	Data any
}

// RecordingEmitter keeps every emitted event for assertions.
type RecordingEmitter struct {
	mu     sync.Mutex
	events []Event
}

func (r *RecordingEmitter) Emit(name string, data any) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.events = append(r.events, Event{Name: name, Data: data})
}

func (r *RecordingEmitter) Names() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	names := make([]string, 0, len(r.events))
	for _, e := range r.events {
		names = append(names, e.Name)
	}
	return names
}

// LastNamed returns the most recent event with the given name.
func (r *RecordingEmitter) LastNamed(name string) (Event, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for i := len(r.events) - 1; i >= 0; i-- {
		if r.events[i].Name == name {
			return r.events[i], true
		}
	}
	return Event{}, false
}

var memoryDatabases atomic.Int64

// NewDatabase opens a private in-memory database. Files on disk are covered by the database package
// tests; here they would only make every test pay for fsync.
func NewDatabase(t *testing.T) *sql.DB {
	t.Helper()
	name := fmt.Sprintf("file:testkit%d?mode=memory&cache=shared&_pragma=foreign_keys(1)", memoryDatabases.Add(1))
	db, err := sql.Open(database.DriverName, name)
	if err != nil {
		t.Fatalf("erro ao abrir banco: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

// NewHistoryStore opens a migrated store over NewDatabase.
func NewHistoryStore(t *testing.T) *history.HistoryStore {
	t.Helper()
	ctx := context.Background()
	store := history.NewHistoryStore(NewDatabase(t))
	if err := store.Migrate(ctx); err != nil {
		t.Fatalf("erro ao migrar: %v", err)
	}
	return store
}

// NewChatService builds a ChatService over a temp store and a temp folder, recording events.
func NewChatService(t *testing.T, prefix string) (*chat.ChatService, *RecordingEmitter) {
	t.Helper()
	emitter := &RecordingEmitter{}
	return chat.NewChatService(NewHistoryStore(t), emitter, prefix, files.NewLayout(t.TempDir())), emitter
}

func AssertCode(t *testing.T, err error, code protocol.Code) {
	t.Helper()
	var protocolErr *protocol.Error
	if !errors.As(err, &protocolErr) || protocolErr.Code != code {
		t.Fatalf("esperava código %s, veio %v", code, err)
	}
}
