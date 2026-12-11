package protocol_test

import (
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

func TestParseRequestReadsEnvelope(t *testing.T) {
	req, err := protocol.ParseRequest([]byte(`{"id":"a1","method":"whatsapp.messages.send","params":{"chatId":"c"}}`))

	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if req.ID != "a1" || req.Method != "whatsapp.messages.send" || string(req.Params) != `{"chatId":"c"}` {
		t.Fatalf("requisição inesperada: %+v", req)
	}
}

func TestParseRequestRejectsInvalidJSON(t *testing.T) {
	_, err := protocol.ParseRequest([]byte(`{nada`))

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
}

func TestParseRequestRejectsMissingID(t *testing.T) {
	_, err := protocol.ParseRequest([]byte(`{"method":"whatsapp.status"}`))

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
}

func TestParseRequestKeepsIDWhenMethodIsMissing(t *testing.T) {
	req, err := protocol.ParseRequest([]byte(`{"id":"a9"}`))

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
	if req.ID != "a9" {
		t.Fatalf("id precisa voltar na resposta de erro, veio %q", req.ID)
	}
}

func TestDecodeParamsFillsStruct(t *testing.T) {
	type params struct {
		ChatID string `json:"chatId"`
	}

	got, err := protocol.DecodeParams[params]([]byte(`{"chatId":"c1"}`))

	if err != nil || got.ChatID != "c1" {
		t.Fatalf("params inesperados: %+v, %v", got, err)
	}
}

func TestDecodeParamsAcceptsMissingParams(t *testing.T) {
	type params struct {
		ChatID string `json:"chatId"`
	}

	got, err := protocol.DecodeParams[params](nil)

	if err != nil || got.ChatID != "" {
		t.Fatalf("params inesperados: %+v, %v", got, err)
	}
}

func TestDecodeParamsRejectsWrongType(t *testing.T) {
	type params struct {
		Limit int `json:"limit"`
	}

	_, err := protocol.DecodeParams[params]([]byte(`{"limit":"dez"}`))

	testkit.AssertCode(t, err, protocol.CodeInvalidRequest)
}
