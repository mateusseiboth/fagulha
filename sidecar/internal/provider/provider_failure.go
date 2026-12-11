package provider

import (
	"errors"
	"fmt"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

// Fail wraps an error from the network client. A protocol error raised below wins; anything else
// becomes "internal" with the given screen message, keeping the cause in the chain for the log.
func Fail(message string, err error) error {
	var protocolErr *protocol.Error
	if errors.As(err, &protocolErr) {
		return err
	}
	return fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeInternal, message), err)
}
