package protocol

import (
	"encoding/json"
	"io"
	"log"
	"sync"
)

// Writer serializes responses and events as JSON Lines. It is safe for concurrent use: every line is
// written under a lock, so goroutines never interleave bytes.
type Writer struct {
	mu  sync.Mutex
	out io.Writer
}

func NewWriter(out io.Writer) *Writer {
	return &Writer{out: out}
}

func (w *Writer) WriteResult(id string, result any) {
	w.writeLine(response{ID: id, Result: result})
}

func (w *Writer) WriteError(id string, err *Error) {
	w.writeLine(response{ID: id, Error: err})
}

// Emit sends an event line; it satisfies domain.Emitter.
func (w *Writer) Emit(name string, data any) {
	w.writeLine(event{Event: name, Data: data})
}

func (w *Writer) writeLine(value any) {
	line, err := json.Marshal(value)
	if err != nil {
		log.Printf("[ERROR] erro ao serializar linha de saída: %v", err)
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, err := w.out.Write(append(line, '\n')); err != nil {
		log.Printf("[ERROR] erro ao escrever no stdout: %v", err)
	}
}
