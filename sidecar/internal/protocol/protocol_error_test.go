package protocol_test

import (
	"errors"
	"fmt"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

func TestErrorFromKeepsWrappedProtocolError(t *testing.T) {
	original := protocol.NewError(protocol.CodeNotFound, "Conversa não encontrada.")
	wrapped := fmt.Errorf("erro ao listar mensagens: %w", original)

	got := protocol.ErrorFrom(wrapped)

	if got.Code != protocol.CodeNotFound || got.Message != "Conversa não encontrada." {
		t.Fatalf("erro inesperado: %+v", got)
	}
}

func TestErrorFromTurnsUnknownErrorIntoInternal(t *testing.T) {
	got := protocol.ErrorFrom(errors.New("disco cheio"))

	if got.Code != protocol.CodeInternal {
		t.Fatalf("código inesperado: %s", got.Code)
	}
	if got.Message == "" || got.Message == "disco cheio" {
		t.Fatalf("mensagem interna não pode vazar detalhe técnico: %q", got.Message)
	}
}

func TestErrorImplementsError(t *testing.T) {
	err := protocol.NewError(protocol.CodeInvalidRequest, "Pedido inválido.")

	if err.Error() != "invalid_request: Pedido inválido." {
		t.Fatalf("texto inesperado: %s", err.Error())
	}
}
