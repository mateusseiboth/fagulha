package provider_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

type fakeProvider struct {
	name       string
	lastMethod string
	lastParams json.RawMessage
	closed     bool
}

func (f *fakeProvider) Name() string { return f.name }

func (f *fakeProvider) Handle(_ context.Context, method string, params json.RawMessage) (any, error) {
	f.lastMethod = method
	f.lastParams = params
	return "ok", nil
}

func (f *fakeProvider) Close() error {
	f.closed = true
	return nil
}

func TestRouterSendsMethodSuffixToProvider(t *testing.T) {
	whatsapp := &fakeProvider{name: "whatsapp"}
	router := provider.NewRouter(whatsapp)

	got, err := router.Dispatch(context.Background(), protocol.Request{
		ID: "1", Method: "whatsapp.messages.send", Params: json.RawMessage(`{"text":"oi"}`),
	})

	if err != nil || got != "ok" {
		t.Fatalf("resultado inesperado: %v, %v", got, err)
	}
	if whatsapp.lastMethod != "messages.send" || string(whatsapp.lastParams) != `{"text":"oi"}` {
		t.Fatalf("provider recebeu %q %s", whatsapp.lastMethod, whatsapp.lastParams)
	}
}

func TestRouterRejectsUnknownProvider(t *testing.T) {
	router := provider.NewRouter(&fakeProvider{name: "whatsapp"})

	_, err := router.Dispatch(context.Background(), protocol.Request{ID: "1", Method: "signal.status"})

	assertCode(t, err, protocol.CodeUnknownMethod)
}

func TestRouterRejectsMethodWithoutProviderPrefix(t *testing.T) {
	router := provider.NewRouter(&fakeProvider{name: "whatsapp"})

	_, err := router.Dispatch(context.Background(), protocol.Request{ID: "1", Method: "status"})

	assertCode(t, err, protocol.CodeUnknownMethod)
}

func TestRouterClosesEveryProvider(t *testing.T) {
	whatsapp := &fakeProvider{name: "whatsapp"}
	telegram := &fakeProvider{name: "telegram"}
	router := provider.NewRouter(whatsapp, telegram)

	router.Close()

	if !whatsapp.closed || !telegram.closed {
		t.Fatal("todos os providers precisam ser fechados")
	}
}

func TestDisabledProviderAnswersProviderDisabledForAnyMethod(t *testing.T) {
	router := provider.NewRouter(provider.NewDisabledProvider("telegram"))

	for _, method := range []string{"telegram.status", "telegram.login.phone", "telegram.qualquer"} {
		_, err := router.Dispatch(context.Background(), protocol.Request{ID: "1", Method: method})
		assertCode(t, err, protocol.CodeProviderDisabled)
	}
}

func TestHandlerMapAnswersUnknownMethod(t *testing.T) {
	handlers := provider.HandlerMap{
		"status": func(context.Context, json.RawMessage) (any, error) { return "s", nil },
	}

	_, err := handlers.Handle(context.Background(), "nada", nil)

	assertCode(t, err, protocol.CodeUnknownMethod)
}

func TestHandlerMapMergeCombinesMaps(t *testing.T) {
	status := func(context.Context, json.RawMessage) (any, error) { return "s", nil }
	list := func(context.Context, json.RawMessage) (any, error) { return "l", nil }

	merged := provider.HandlerMap{"status": status}.Merge(provider.HandlerMap{"chats.list": list})

	got, err := merged.Handle(context.Background(), "chats.list", nil)
	if err != nil || got != "l" {
		t.Fatalf("resultado inesperado: %v, %v", got, err)
	}
}

func assertCode(t *testing.T, err error, code protocol.Code) {
	t.Helper()
	var protocolErr *protocol.Error
	if !errors.As(err, &protocolErr) || protocolErr.Code != code {
		t.Fatalf("esperava código %s, veio %v", code, err)
	}
}

func TestBrokenProviderAnswersInternalForAnyMethod(t *testing.T) {
	router := provider.NewRouter(provider.NewBrokenProvider("whatsapp"))

	_, err := router.Dispatch(context.Background(), protocol.Request{ID: "1", Method: "whatsapp.status"})

	assertCode(t, err, protocol.CodeInternal)
}
