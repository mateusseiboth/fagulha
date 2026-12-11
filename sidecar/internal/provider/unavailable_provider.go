package provider

import (
	"context"
	"encoding/json"

	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

// UnavailableProvider answers the same error to every method and never touches disk or network.
type UnavailableProvider struct {
	name string
	err  *protocol.Error
}

// NewDisabledProvider is used when the provider flag is off.
func NewDisabledProvider(name string) *UnavailableProvider {
	return &UnavailableProvider{name: name, err: protocol.NewError(protocol.CodeProviderDisabled,
		DisplayName(name)+" está desligado. Ative nas configurações do app.")}
}

// NewBrokenProvider is used when the provider could not open its data, so the other one keeps working.
func NewBrokenProvider(name string) *UnavailableProvider {
	return &UnavailableProvider{name: name, err: protocol.NewError(protocol.CodeInternal,
		"Não foi possível abrir os dados do "+DisplayName(name)+". Reinicie o app.")}
}

func (u *UnavailableProvider) Name() string { return u.name }

func (u *UnavailableProvider) Handle(context.Context, string, json.RawMessage) (any, error) {
	return nil, u.err
}

func (u *UnavailableProvider) Close() error { return nil }
