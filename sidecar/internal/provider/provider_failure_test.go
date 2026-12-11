package provider_test

import (
	"errors"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

func TestFailTurnsPlainErrorIntoInternalWithScreenMessage(t *testing.T) {
	cause := errors.New("timeout de socket")

	err := provider.Fail("Mensagem não enviada. Tente de novo.", cause)

	got := protocol.ErrorFrom(err)
	if got.Code != protocol.CodeInternal || got.Message != "Mensagem não enviada. Tente de novo." {
		t.Fatalf("erro inesperado: %+v", got)
	}
	if !errors.Is(err, cause) {
		t.Fatal("a causa precisa continuar na cadeia para o log")
	}
}

func TestFailKeepsProtocolErrorFromBelow(t *testing.T) {
	cause := protocol.NewError(protocol.CodeInvalidRequest, "Conversa inválida.")

	err := provider.Fail("Mensagem não enviada. Tente de novo.", cause)

	if got := protocol.ErrorFrom(err); got != cause {
		t.Fatalf("erro de protocolo de baixo precisa vencer: %+v", got)
	}
}
