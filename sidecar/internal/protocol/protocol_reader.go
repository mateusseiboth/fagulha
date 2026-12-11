package protocol

import (
	"bytes"
	"encoding/json"
	"fmt"
)

// ParseRequest decodes one input line. The returned request keeps whatever id was readable, so the
// error response can still be correlated by the UI.
func ParseRequest(line []byte) (Request, error) {
	var req Request
	if err := json.Unmarshal(line, &req); err != nil {
		return Request{}, fmt.Errorf("erro ao decodificar requisição: %w", invalidRequest())
	}
	if req.ID == "" || req.Method == "" {
		return req, invalidRequest()
	}
	return req, nil
}

// DecodeParams decodes the params object into T. Missing params decode into the zero value.
func DecodeParams[T any](raw json.RawMessage) (T, error) {
	var params T
	if len(bytes.TrimSpace(raw)) == 0 {
		return params, nil
	}
	if err := json.Unmarshal(raw, &params); err != nil {
		return params, fmt.Errorf("erro ao decodificar params: %w", invalidRequest())
	}
	return params, nil
}

func invalidRequest() *Error {
	return NewError(CodeInvalidRequest, "Pedido inválido. Atualize o app e tente de novo.")
}
