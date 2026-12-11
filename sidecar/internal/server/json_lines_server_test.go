package server_test

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/server"
)

type fakeDispatcher struct{}

func (fakeDispatcher) Dispatch(_ context.Context, req protocol.Request) (any, error) {
	results := map[string]func() (any, error){
		"echo.ok":   func() (any, error) { return map[string]string{"method": req.Method}, nil },
		"echo.fail": func() (any, error) { return nil, protocol.NewError(protocol.CodeNotFound, "Não achei.") },
	}
	return results[req.Method]()
}

func TestServerAnswersEveryRequestWithItsID(t *testing.T) {
	input := strings.Join([]string{
		`{"id":"1","method":"echo.ok"}`,
		`{"id":"2","method":"echo.fail"}`,
	}, "\n") + "\n"

	lines := serve(t, input)

	assertContains(t, lines, `{"id":"1","result":{"method":"echo.ok"}}`)
	assertContains(t, lines, `{"id":"2","error":{"code":"not_found","message":"Não achei."}}`)
}

func TestServerAnswersInvalidJSONWithInvalidRequest(t *testing.T) {
	lines := serve(t, "{quebrado\n")

	if len(lines) != 1 {
		t.Fatalf("esperava 1 linha, veio %v", lines)
	}
	var got struct {
		ID    string          `json:"id"`
		Error *protocol.Error `json:"error"`
	}
	if err := json.Unmarshal([]byte(lines[0]), &got); err != nil {
		t.Fatalf("linha não é JSON: %v", err)
	}
	if got.Error == nil || got.Error.Code != protocol.CodeInvalidRequest {
		t.Fatalf("esperava invalid_request, veio %s", lines[0])
	}
}

func TestServerSkipsBlankLines(t *testing.T) {
	lines := serve(t, "\n   \n"+`{"id":"1","method":"echo.ok"}`+"\n")

	if len(lines) != 1 {
		t.Fatalf("esperava 1 linha, veio %v", lines)
	}
}

func TestServerAcceptsLongLines(t *testing.T) {
	long := `{"id":"1","method":"echo.ok","params":{"text":"` + strings.Repeat("a", 200_000) + `"}}` + "\n"

	lines := serve(t, long)

	assertContains(t, lines, `{"id":"1","result":{"method":"echo.ok"}}`)
}

func serve(t *testing.T, input string) []string {
	t.Helper()
	var out bytes.Buffer
	srv := server.NewJSONLinesServer(fakeDispatcher{}, protocol.NewWriter(&out))

	if err := srv.Serve(context.Background(), strings.NewReader(input)); err != nil {
		t.Fatalf("erro ao servir: %v", err)
	}
	text := strings.TrimSuffix(out.String(), "\n")
	if text == "" {
		return nil
	}
	return strings.Split(text, "\n")
}

func assertContains(t *testing.T, lines []string, want string) {
	t.Helper()
	for _, line := range lines {
		if line == want {
			return
		}
	}
	t.Fatalf("linha %s ausente em %v", want, lines)
}
