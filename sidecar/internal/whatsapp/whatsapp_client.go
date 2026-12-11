// Package whatsapp implements the WhatsApp provider on top of whatsmeow (multi-device, QR pairing).
package whatsapp

import (
	"context"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

// Client is everything the provider needs from WhatsApp. The real one wraps whatsmeow; tests use a
// fake so no account is ever touched.
type Client interface {
	HasSession() bool
	Account() *domain.Account
	// Connect opens the socket. Without a session it starts pairing and reports QR codes to the
	// listener.
	Connect() error
	Disconnect()
	// Logout unlinks this device; offline, it only forgets the local session.
	Logout(ctx context.Context) error
	chat.Messenger
	SetListener(listener Listener)
	Close() error
}

// Listener receives what happens on the socket, already translated to domain types.
type Listener interface {
	OnQR(code string)
	OnPairingFailed()
	OnConnected()
	OnDisconnected()
	OnLoggedOut()
	OnMessage(chat history.ChatInfo, msg domain.Message)
	OnHistoryChat(chat history.ChatInfo, unread int, msgs []domain.Message)
}

// QRCode is the data of the whatsapp.qr event.
type QRCode struct {
	Code string `json:"code"`
}
