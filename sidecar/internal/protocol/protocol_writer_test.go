package protocol_test

import (
	"bytes"
	"strings"
	"sync"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

func TestWriterWritesResultLine(t *testing.T) {
	var out bytes.Buffer
	writer := protocol.NewWriter(&out)

	writer.WriteResult("a1", map[string]string{"state": "disconnected"})

	assertLines(t, out.String(), `{"id":"a1","result":{"state":"disconnected"}}`)
}

func TestWriterWritesEmptyObjectResult(t *testing.T) {
	var out bytes.Buffer
	writer := protocol.NewWriter(&out)

	writer.WriteResult("a1", struct{}{})

	assertLines(t, out.String(), `{"id":"a1","result":{}}`)
}

func TestWriterWritesErrorLine(t *testing.T) {
	var out bytes.Buffer
	writer := protocol.NewWriter(&out)

	writer.WriteError("a2", protocol.NewError(protocol.CodeProviderDisabled, "WhatsApp desligado."))

	assertLines(t, out.String(), `{"id":"a2","error":{"code":"provider_disabled","message":"WhatsApp desligado."}}`)
}

func TestWriterEmitsEventLine(t *testing.T) {
	var out bytes.Buffer
	writer := protocol.NewWriter(&out)

	writer.Emit("whatsapp.qr", map[string]string{"code": "2@abc"})

	assertLines(t, out.String(), `{"event":"whatsapp.qr","data":{"code":"2@abc"}}`)
}

func TestWriterKeepsLinesIntactUnderConcurrency(t *testing.T) {
	var out bytes.Buffer
	writer := protocol.NewWriter(&out)
	var wg sync.WaitGroup

	for range 50 {
		wg.Go(func() { writer.Emit("telegram.chat", map[string]string{"id": strings.Repeat("x", 512)}) })
	}
	wg.Wait()

	lines := strings.Split(strings.TrimSuffix(out.String(), "\n"), "\n")
	if len(lines) != 50 {
		t.Fatalf("esperava 50 linhas, veio %d", len(lines))
	}
}

func assertLines(t *testing.T, got string, want ...string) {
	t.Helper()
	expected := strings.Join(want, "\n") + "\n"
	if got != expected {
		t.Fatalf("saída diferente\n got: %q\nwant: %q", got, expected)
	}
}
