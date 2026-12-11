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

type Message struct {
	ID         string   `json:"id"`
	ChatID     string   `json:"chatId"`
	SenderID   string   `json:"senderId"`
	SenderName string   `json:"senderName"`
	FromMe     bool     `json:"fromMe"`
	Timestamp  int64    `json:"timestamp"`
	Text       string   `json:"text,omitempty"`
	ReplyTo    *ReplyTo `json:"replyTo,omitempty"`
	Media      *Media   `json:"media,omitempty"`
}

type Chat struct {
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	Kind        ChatKind `json:"kind"`
	Unread      int      `json:"unread"`
	LastMessage *Message `json:"lastMessage,omitempty"`
	AvatarPath  string   `json:"avatarPath,omitempty"`
}

// Emitter publishes protocol events (lines without id) to the UI.
type Emitter interface {
	Emit(event string, data any)
}
