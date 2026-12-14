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
	chat.Interactor
	chat.StickerSource
	// ResolveChat names a chat of the history again; an empty title means nothing is known.
	ResolveChat(ctx context.Context, info history.ChatInfo) history.ChatInfo
	// CanonicalChatID is the id a chat is stored under: the phone number of a known LID.
	CanonicalChatID(ctx context.Context, chatID string) string
	// MoveChatData brings the download data of a chat merged into another one.
	MoveChatData(ctx context.Context, fromID, intoID string) error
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
	// OnChatRenamed: a contact or group got a name; the chat may or may not be in the history.
	OnChatRenamed(chat history.ChatInfo)
	// OnNamesSynced: contacts or groups arrived in bulk; chats without name can be named now.
	OnNamesSynced()
	OnPictureChanged(chatID string)
	// OnMessageChanged: a receipt, reaction, edit or deletion arrived for a message of the history.
	OnMessageChanged(chatID, messageID string, change chat.MessageChange)
	OnTyping(typing domain.Typing)
	OnPresence(presence domain.Presence)
	// OnChatMuted: mutedUntil is 0 when unmuted and history.MutedForever without end.
	OnChatMuted(chatID string, mutedUntil int64)
	OnChatArchived(chatID string, archived bool)
	// OnChatRead: the chat was read on the phone or another device.
	OnChatRead(chatID string)
	OnStickersChanged()
}

// QRCode is the data of the whatsapp.qr event.
type QRCode struct {
	Code string `json:"code"`
}
