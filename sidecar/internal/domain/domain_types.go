// Package domain holds the wire types shared by every provider, mirroring docs/sidecar-protocol.md.
package domain

// ProviderState is the connection state reported to the UI.
type ProviderState string

const (
	StateDisconnected     ProviderState = "disconnected"
	StateConnecting       ProviderState = "connecting"
	StatePairing          ProviderState = "pairing"
	StateCodeRequired     ProviderState = "code_required"
	StatePasswordRequired ProviderState = "password_required"
	StateConnected        ProviderState = "connected"
)

// ChatKind tells the UI how to render a conversation.
type ChatKind string

const (
	ChatKindDirect  ChatKind = "direct"
	ChatKindGroup   ChatKind = "group"
	ChatKindChannel ChatKind = "channel"
)

// MediaKind is the media category. Voice is a recorded voice note (PTT on WhatsApp).
type MediaKind string

const (
	MediaKindImage    MediaKind = "image"
	MediaKindSticker  MediaKind = "sticker"
	MediaKindAudio    MediaKind = "audio"
	MediaKindVoice    MediaKind = "voice"
	MediaKindVideo    MediaKind = "video"
	MediaKindDocument MediaKind = "document"
)

// MessageStatus is how far one of my messages got: accepted by the server, delivered or read.
type MessageStatus string

const (
	StatusSent      MessageStatus = "sent"
	StatusDelivered MessageStatus = "delivered"
	StatusRead      MessageStatus = "read"
)

// statusRanks orders the statuses; a status never goes back.
var statusRanks = map[MessageStatus]int{StatusSent: 1, StatusDelivered: 2, StatusRead: 3}

// IsAfter reports whether s is further along than other.
func (s MessageStatus) IsAfter(other MessageStatus) bool {
	return statusRanks[s] > statusRanks[other]
}

// TypingState is what a person is doing in a chat right now.
type TypingState string

const (
	TypingComposing TypingState = "composing"
	TypingRecording TypingState = "recording"
	TypingPaused    TypingState = "paused"
)

type Account struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type ProviderStatus struct {
	State   ProviderState `json:"state"`
	Account *Account      `json:"account,omitempty"`
}

type ReplyTo struct {
	ID   string `json:"id"`
	Text string `json:"text,omitempty"`
}

// Media describes an attachment. Thumbnail is the base64 JPEG preview that comes inside the message;
// Path is the local file once downloaded or when this app sent it.
type Media struct {
	Kind            MediaKind `json:"kind"`
	Mime            string    `json:"mime"`
	FileName        string    `json:"fileName,omitempty"`
	Size            int64     `json:"size,omitempty"`
	DurationSeconds int       `json:"durationSeconds,omitempty"`
	Width           int       `json:"width,omitempty"`
	Height          int       `json:"height,omitempty"`
	Thumbnail       string    `json:"thumbnail,omitempty"`
	Path            string    `json:"path,omitempty"`
	Caption         string    `json:"caption,omitempty"`
}

// Reaction is one emoji on a message; each person keeps at most one per message.
type Reaction struct {
	Emoji      string `json:"emoji"`
	SenderID   string `json:"senderId"`
	SenderName string `json:"senderName"`
	FromMe     bool   `json:"fromMe"`
}

// Message is a conversation message. Status only exists on my own messages; Deleted means it was
// deleted for everyone, so the content is gone and only the notice stays.
type Message struct {
	ID         string        `json:"id"`
	ChatID     string        `json:"chatId"`
	SenderID   string        `json:"senderId"`
	SenderName string        `json:"senderName"`
	FromMe     bool          `json:"fromMe"`
	Timestamp  int64         `json:"timestamp"`
	Text       string        `json:"text,omitempty"`
	ReplyTo    *ReplyTo      `json:"replyTo,omitempty"`
	Media      *Media        `json:"media,omitempty"`
	Status     MessageStatus `json:"status,omitempty"`
	Reactions  []Reaction    `json:"reactions,omitempty"`
	Edited     bool          `json:"edited,omitempty"`
	Deleted    bool          `json:"deleted,omitempty"`
	Forwarded  bool          `json:"forwarded,omitempty"`
}

// Member is a participant of a group, answered by chat.members.
type Member struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Admin bool   `json:"admin"`
}

// Typing is the data of the <p>.typing event.
type Typing struct {
	ChatID     string      `json:"chatId"`
	SenderID   string      `json:"senderId"`
	SenderName string      `json:"senderName"`
	State      TypingState `json:"state"`
}

// Presence is the data of the <p>.presence event; LastSeen is epoch milliseconds, when known.
type Presence struct {
	ChatID   string `json:"chatId"`
	Online   bool   `json:"online"`
	LastSeen int64  `json:"lastSeen,omitempty"`
}

type Chat struct {
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	Kind        ChatKind `json:"kind"`
	Unread      int      `json:"unread"`
	LastMessage *Message `json:"lastMessage,omitempty"`
	AvatarPath  string   `json:"avatarPath,omitempty"`
	Muted       bool     `json:"muted,omitempty"`
	// MutedUntil is epoch ms; absent while muted means forever.
	MutedUntil int64 `json:"mutedUntil,omitempty"`
	Archived   bool  `json:"archived,omitempty"`
}

// StickerGroup is where a sticker of the account comes from.
type StickerGroup string

const (
	StickerGroupFavorite StickerGroup = "favorite"
	StickerGroupRecent   StickerGroup = "recent"
	StickerGroupSet      StickerGroup = "set"
)

// StickerItem is one sticker of the account, answered by stickers.list. ID is stable: the file
// SHA-256 in hex on WhatsApp, the document id on Telegram.
type StickerItem struct {
	ID        string       `json:"id"`
	Group     StickerGroup `json:"group"`
	SetTitle  string       `json:"setTitle,omitempty"`
	Mime      string       `json:"mime"`
	Animated  bool         `json:"animated,omitempty"`
	Width     int          `json:"width,omitempty"`
	Height    int          `json:"height,omitempty"`
	Path      string       `json:"path,omitempty"`
	Thumbnail string       `json:"thumbnail,omitempty"`
}

// Emitter publishes protocol events (lines without id) to the UI.
type Emitter interface {
	Emit(event string, data any)
}
