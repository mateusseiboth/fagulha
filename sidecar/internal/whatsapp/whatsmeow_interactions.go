package whatsapp

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"time"

	"go.mau.fi/whatsmeow/appstate"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"google.golang.org/protobuf/proto"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

// typingPresences: recording is "composing" with audio media on WhatsApp.
var typingPresences = map[domain.TypingState]chatPresenceKey{
	domain.TypingComposing: {types.ChatPresenceComposing, types.ChatPresenceMediaText},
	domain.TypingRecording: {types.ChatPresenceComposing, types.ChatPresenceMediaAudio},
	domain.TypingPaused:    {types.ChatPresencePaused, types.ChatPresenceMediaText},
}

// contextSetters put a context (quote, forwarded mark) on whichever part a message has.
var contextSetters = []func(*waE2E.Message, *waE2E.ContextInfo) bool{
	func(m *waE2E.Message, info *waE2E.ContextInfo) bool {
		part := m.GetExtendedTextMessage()
		return part != nil && setContext(func() { part.ContextInfo = info })
	},
	func(m *waE2E.Message, info *waE2E.ContextInfo) bool {
		part := m.GetImageMessage()
		return part != nil && setContext(func() { part.ContextInfo = info })
	},
	func(m *waE2E.Message, info *waE2E.ContextInfo) bool {
		part := m.GetVideoMessage()
		return part != nil && setContext(func() { part.ContextInfo = info })
	},
	func(m *waE2E.Message, info *waE2E.ContextInfo) bool {
		part := m.GetAudioMessage()
		return part != nil && setContext(func() { part.ContextInfo = info })
	},
	func(m *waE2E.Message, info *waE2E.ContextInfo) bool {
		part := m.GetDocumentMessage()
		return part != nil && setContext(func() { part.ContextInfo = info })
	},
	func(m *waE2E.Message, info *waE2E.ContextInfo) bool {
		part := m.GetStickerMessage()
		return part != nil && setContext(func() { part.ContextInfo = info })
	},
}

func setContext(apply func()) bool {
	apply()
	return true
}

func markForwarded(msg *waE2E.Message) {
	info := &waE2E.ContextInfo{IsForwarded: proto.Bool(true), ForwardingScore: proto.Uint32(1)}
	for _, set := range contextSetters {
		if set(msg, info) {
			return
		}
	}
}

func unsupportedHere() *protocol.Error {
	return protocol.NewError(protocol.CodeInvalidRequest, "Não é possível fazer isso nesta conversa.")
}

// SubscribePresence only makes sense for a person; groups and channels have no presence.
func (c *whatsmeowClient) SubscribePresence(ctx context.Context, chatID string) error {
	jid, err := parseChatJID(chatID)
	if err != nil || chatKindOf(jid) != domain.ChatKindDirect {
		return err
	}
	if err := c.current().SubscribePresence(ctx, jid); err != nil {
		return fmt.Errorf("erro ao pedir presença de %s: %w", chatID, err)
	}
	return nil
}

func (c *whatsmeowClient) SendTyping(ctx context.Context, chatID string, state domain.TypingState) error {
	jid, err := parseChatJID(chatID)
	if err != nil {
		return err
	}
	presence := typingPresences[state]
	if err := c.current().SendChatPresence(ctx, jid, presence.state, presence.media); err != nil {
		return fmt.Errorf("erro ao enviar digitando para %s: %w", chatID, err)
	}
	return nil
}

func (c *whatsmeowClient) React(ctx context.Context, msg domain.Message, emoji string) error {
	jid, err := parseConversationJID(msg.ChatID)
	if err != nil {
		return err
	}
	return c.sendProtocol(ctx, jid, c.current().BuildReaction(jid, senderOf(msg), msg.ID, emoji), "reação")
}

// parseConversationJID refuses channels: reactions, deletions and edits there need another API.
func parseConversationJID(chatID string) (types.JID, error) {
	jid, err := parseChatJID(chatID)
	if err != nil {
		return jid, err
	}
	if jid.Server == types.NewsletterServer {
		return jid, unsupportedHere()
	}
	return jid, nil
}

// senderOf: my own messages are addressed without sender, the others by who sent them.
func senderOf(msg domain.Message) types.JID {
	sender, err := types.ParseJID(msg.SenderID)
	if msg.FromMe || err != nil {
		return types.EmptyJID
	}
	return sender
}

func (c *whatsmeowClient) sendProtocol(ctx context.Context, jid types.JID, msg *waE2E.Message, what string) error {
	if _, err := c.current().SendMessage(ctx, jid, msg); err != nil {
		return fmt.Errorf("erro ao enviar %s pelo WhatsApp: %w", what, err)
	}
	return nil
}

func (c *whatsmeowClient) Revoke(ctx context.Context, msg domain.Message) error {
	jid, err := parseConversationJID(msg.ChatID)
	if err != nil {
		return err
	}
	return c.sendProtocol(ctx, jid, c.current().BuildRevoke(jid, types.EmptyJID, msg.ID), "exclusão")
}

func (c *whatsmeowClient) Edit(ctx context.Context, msg domain.Message, text string) error {
	jid, err := parseConversationJID(msg.ChatID)
	if err != nil {
		return err
	}
	edit := c.current().BuildEdit(jid, msg.ID, &waE2E.Message{Conversation: proto.String(text)})
	return c.sendProtocol(ctx, jid, edit, "edição")
}

// Forward sends the content again marked as forwarded. A file reuses the upload already on the
// server when its keys were kept; otherwise the downloaded copy is uploaded again.
func (c *whatsmeowClient) Forward(ctx context.Context, msg domain.Message, toChatID string) (chat.SentMessage, error) {
	to, err := parseChatJID(toChatID)
	if err != nil {
		return chat.SentMessage{}, err
	}
	if msg.Media != nil && to.Server == types.NewsletterServer {
		return chat.SentMessage{}, unsupportedHere()
	}
	content, err := c.buildForwardContent(ctx, msg, to)
	if err != nil {
		return chat.SentMessage{}, err
	}
	markForwarded(content)
	resp, err := c.current().SendMessage(ctx, to, content)
	if err != nil {
		return chat.SentMessage{}, fmt.Errorf("erro ao encaminhar pelo WhatsApp: %w", err)
	}
	if err := c.media.Save(ctx, toChatID, resp.ID, content); err != nil {
		return chat.SentMessage{}, err
	}
	return chat.SentMessage{ID: resp.ID, Timestamp: resp.Timestamp.UnixMilli(), SenderID: c.ownID(), ChatKind: chatKindOf(to)}, nil
}

func (c *whatsmeowClient) buildForwardContent(ctx context.Context, msg domain.Message, to types.JID) (*waE2E.Message, error) {
	if msg.Media == nil {
		return &waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: proto.String(msg.Text)}}, nil
	}
	stored, err := c.media.Find(ctx, msg.ChatID, msg.ID)
	if err == nil {
		return proto.CloneOf(stored), nil
	}
	if !errors.Is(err, errNoMediaSource) {
		return nil, err
	}
	return c.uploadAgain(ctx, msg, to)
}

// uploadAgain sends the local copy of a file whose download keys were never kept.
func (c *whatsmeowClient) uploadAgain(ctx context.Context, msg domain.Message, to types.JID) (*waE2E.Message, error) {
	sender, supported := mediaSenders[msg.Media.Kind]
	if msg.Media.Path == "" || !supported {
		return nil, fmt.Errorf("mensagem %s: %w", msg.ID, chat.ErrMediaUnavailable)
	}
	data, err := os.ReadFile(msg.Media.Path)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", chat.ErrMediaUnavailable, err)
	}
	uploaded, err := c.current().Upload(ctx, data, sender.uploadType)
	if err != nil {
		return nil, fmt.Errorf("erro ao subir arquivo para o WhatsApp: %w", err)
	}
	thumbnail, _ := base64.StdEncoding.DecodeString(msg.Media.Thumbnail)
	outgoing := chat.OutgoingMedia{ChatID: to.String(), Data: data, Media: *msg.Media, Thumbnail: thumbnail}
	return buildMediaMessage(outgoing, uploaded), nil
}

func (c *whatsmeowClient) ListMembers(ctx context.Context, chatID string) ([]domain.Member, error) {
	jid, err := parseChatJID(chatID)
	if err != nil {
		return nil, err
	}
	if chatKindOf(jid) != domain.ChatKindGroup {
		return nil, chat.NotGroup()
	}
	info, err := c.current().GetGroupInfo(ctx, jid)
	if err != nil {
		return nil, fmt.Errorf("erro ao ler participantes de %s: %w", chatID, err)
	}
	members := make([]domain.Member, 0, len(info.Participants))
	for _, participant := range info.Participants {
		members = append(members, domain.Member{
			ID:    participant.JID.ToNonAD().String(),
			Name:  c.memberName(ctx, participant),
			Admin: participant.IsAdmin || participant.IsSuperAdmin,
		})
	}
	return members, nil
}

func (c *whatsmeowClient) memberName(ctx context.Context, participant types.GroupParticipant) string {
	source := types.MessageSource{Sender: participant.JID, IsFromMe: c.isOwn(participant.JID)}
	return c.currentNames().resolveSender(ctx, types.MessageInfo{MessageSource: source, PushName: participant.DisplayName})
}

// isOwn compares by user: I may appear by phone number or by LID.
func (c *whatsmeowClient) isOwn(jid types.JID) bool {
	device := c.current().Store
	if device.ID == nil {
		return false
	}
	return jid.User == device.ID.User || jid.User == device.GetLID().User
}

// Archive addresses the chat by its phone number, never by the LID, as the chat is stored.
func (c *whatsmeowClient) Archive(ctx context.Context, target domain.Chat, archived bool) error {
	jid, err := parseChatJID(target.ID)
	if err != nil {
		return err
	}
	jid = c.currentNames().canonicalChat(ctx, jid)
	lastAt, lastKey := buildLastMessageKey(jid, target.LastMessage)
	if err := c.current().SendAppState(ctx, appstate.BuildArchive(jid, archived, lastAt, lastKey)); err != nil {
		return fmt.Errorf("erro ao arquivar %s no WhatsApp: %w", target.ID, err)
	}
	return nil
}

// buildLastMessageKey points the archive at the last message known here; without one, whatsmeow
// marks the range with the current time.
func buildLastMessageKey(chatJID types.JID, last *domain.Message) (time.Time, *waCommon.MessageKey) {
	if last == nil {
		return time.Time{}, nil
	}
	key := &waCommon.MessageKey{
		RemoteJID:   proto.String(chatJID.String()),
		FromMe:      proto.Bool(last.FromMe),
		ID:          proto.String(last.ID),
		Participant: participantOf(chatJID, *last),
	}
	return time.UnixMilli(last.Timestamp), key
}

// participantOf: only a group message from someone else names who sent it.
func participantOf(chatJID types.JID, msg domain.Message) *string {
	sender := senderOf(msg)
	if chatKindOf(chatJID) != domain.ChatKindGroup || sender.IsEmpty() {
		return nil
	}
	return proto.String(sender.String())
}
