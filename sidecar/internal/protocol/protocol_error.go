// Package protocol implements the JSON Lines envelope spoken with the UI over stdin/stdout.
package protocol

import (
	"errors"
	"fmt"
)

// Code is one of the error codes listed in the contract.
type Code string

const (
	CodeInvalidRequest   Code = "invalid_request"
	CodeUnknownMethod    Code = "unknown_method"
	CodeProviderDisabled Code = "provider_disabled"
	CodeNotConnected     Code = "not_connected"
	CodeNotFound         Code = "not_found"
	CodeAuthRequired     Code = "auth_required"
	CodeInternal         Code = "internal"
)

const internalMessage = "Algo deu errado. Tente de novo."

// Error is an error the UI can show: Message is screen text in Portuguese.
type Error struct {
	Code    Code   `json:"code"`
	Message string `json:"message"`
}

func NewError(code Code, message string) *Error {
	return &Error{Code: code, Message: message}
}

func (e *Error) Error() string {
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

// ErrorFrom extracts the protocol error from a wrapped chain. Anything else becomes "internal",
// so technical details never reach the screen.
func ErrorFrom(err error) *Error {
	var protocolErr *Error
	if errors.As(err, &protocolErr) {
		return protocolErr
	}
	return NewError(CodeInternal, internalMessage)
}
