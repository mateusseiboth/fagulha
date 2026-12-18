package telegram

import (
	"context"
	"fmt"

	"github.com/gotd/td/tg"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// maxListedMembers is the size of one page of participants; larger groups show the most recent ones.
const maxListedMembers = 200

var sendActions = map[domain.TypingState]func() tg.SendMessageActionClass{
	domain.TypingComposing: func() tg.SendMessageActionClass { return &tg.SendMessageTypingAction{} },
	domain.TypingRecording: func() tg.SendMessageActionClass { return &tg.SendMessageRecordAudioAction{} },
	domain.TypingPaused:    func() tg.SendMessageActionClass { return &tg.SendMessageCancelAction{} },
}

// peerCall is what every interaction needs: the API of the live connection and the addressed peer.
type peerCall struct {
	api   *tg.Client
	peer  peerRecord
	input tg.InputPeerClass
	kind  string
	id    int64
}

func (c *gotdClient) preparePeer(ctx context.Context, chatID string) (peerCall, error) {
	run, err := c.currentRun()
	if err != nil {
		return peerCall{}, err
	}
	peer, err := c.findPeer(ctx, chatID)
	if err != nil {
		return peerCall{}, err
	}
	input, err := buildInputPeer(peer)
	if err != nil {
		return peerCall{}, err
	}
	kind, id, err := parseChatID(peer.ChatID)
	if err != nil {
		return peerCall{}, err
	}
	return peerCall{api: run.client.API(), peer: peer, input: input, kind: kind, id: id}, nil
}

// SubscribePresence reads the current status of a person now; Telegram sends later changes by itself.
// Groups and channels have no presence.
func (c *gotdClient) SubscribePresence(ctx context.Context, chatID string) error {
	call, err := c.preparePeer(ctx, chatID)
	if err != nil || call.kind != peerTypeUser {
		return err
	}
	users, err := call.api.UsersGetUsers(ctx, []tg.InputUserClass{&tg.InputUser{UserID: call.id, AccessHash: call.peer.AccessHash}})
	if err != nil {
		return fmt.Errorf("erro ao ler status de %s no Telegram: %w", chatID, err)
	}
	for _, userClass := range users {
		if user, ok := userClass.(*tg.User); ok && user.ID == call.id {
			c.currentListener().OnPresence(buildPresence(chatID, user.Status))
		}
	}
	return nil
}

func (c *gotdClient) SendTyping(ctx context.Context, chatID string, state domain.TypingState) error {
	call, err := c.preparePeer(ctx, chatID)
	if err != nil {
		return err
	}
	if _, err := call.api.MessagesSetTyping(ctx, &tg.MessagesSetTypingRequest{Peer: call.input, Action: sendActions[state]()}); err != nil {
		return fmt.Errorf("erro ao enviar digitando no Telegram: %w", err)
	}
	return nil
}

// React with an empty emoji sends an empty list, which removes my reaction.
func (c *gotdClient) React(ctx context.Context, msg domain.Message, emoji string) error {
	call, err := c.preparePeer(ctx, msg.ChatID)
	if err != nil {
		return err
	}
	reactions := []tg.ReactionClass{}
	if emoji != "" {
		reactions = append(reactions, &tg.ReactionEmoji{Emoticon: emoji})
	}
	request := &tg.MessagesSendReactionRequest{Peer: call.input, MsgID: parseMessageID(msg.ID), Reaction: reactions}
	if _, err := call.api.MessagesSendReaction(ctx, request); err != nil {
		return fmt.Errorf("erro ao reagir no Telegram: %w", err)
	}
	return nil
}

var revokers = map[string]func(ctx context.Context, call peerCall, ids []int) error{
	peerTypeUser: revokePrivate,
	peerTypeChat: revokePrivate,
	peerTypeChannel: func(ctx context.Context, call peerCall, ids []int) error {
		channel := &tg.InputChannel{ChannelID: call.id, AccessHash: call.peer.AccessHash}
		_, err := call.api.ChannelsDeleteMessages(ctx, &tg.ChannelsDeleteMessagesRequest{Channel: channel, ID: ids})
		return err
	},
}

func revokePrivate(ctx context.Context, call peerCall, ids []int) error {
	_, err := call.api.MessagesDeleteMessages(ctx, &tg.MessagesDeleteMessagesRequest{Revoke: true, ID: ids})
	return err
}

func (c *gotdClient) Revoke(ctx context.Context, msg domain.Message) error {
	call, err := c.preparePeer(ctx, msg.ChatID)
	if err != nil {
		return err
	}
	if err := revokers[call.kind](ctx, call, []int{parseMessageID(msg.ID)}); err != nil {
		return fmt.Errorf("erro ao apagar mensagem no Telegram: %w", err)
	}
	return nil
}

func (c *gotdClient) Edit(ctx context.Context, msg domain.Message, text string) error {
	call, err := c.preparePeer(ctx, msg.ChatID)
	if err != nil {
		return err
	}
	request := &tg.MessagesEditMessageRequest{Peer: call.input, ID: parseMessageID(msg.ID)}
	request.SetMessage(text)
	if _, err := call.api.MessagesEditMessage(ctx, request); err != nil {
		return fmt.Errorf("erro ao editar mensagem no Telegram: %w", err)
	}
	return nil
}

func (c *gotdClient) Forward(ctx context.Context, msg domain.Message, toChatID string) (chat.SentMessage, error) {
	from, err := c.preparePeer(ctx, msg.ChatID)
	if err != nil {
		return chat.SentMessage{}, err
	}
	to, err := c.preparePeer(ctx, toChatID)
	if err != nil {
		return chat.SentMessage{}, err
	}
	randomID, err := buildRandomID()
	if err != nil {
		return chat.SentMessage{}, err
	}
	result, err := from.api.MessagesForwardMessages(ctx, &tg.MessagesForwardMessagesRequest{
		FromPeer: from.input, ID: []int{parseMessageID(msg.ID)}, RandomID: []int64{randomID}, ToPeer: to.input,
	})
	if err != nil {
		return chat.SentMessage{}, fmt.Errorf("erro ao encaminhar no Telegram: %w", err)
	}
	return c.buildSent(to.peer, result)
}

// memberRef is one participant before naming: Telegram lists ids and roles, names come in the users.
type memberRef struct {
	userID int64
	admin  bool
}

var memberListers = map[string]func(ctx context.Context, call peerCall) ([]memberRef, []tg.UserClass, error){
	peerTypeChat:    listChatMembers,
	peerTypeChannel: listChannelMembers,
}

func (c *gotdClient) ListMembers(ctx context.Context, chatID string) ([]domain.Member, error) {
	call, err := c.preparePeer(ctx, chatID)
	if err != nil {
		return nil, err
	}
	list, isGroup := memberListers[call.kind]
	if !isGroup {
		return nil, chat.NotGroup()
	}
	refs, users, err := list(ctx, call)
	if err != nil {
		return nil, fmt.Errorf("erro ao ler participantes de %s no Telegram: %w", chatID, err)
	}
	entities := tg.Entities{Users: usersByID(users)}
	c.savePeers(ctx, entities)
	return c.nameMembers(refs, entities), nil
}

func (c *gotdClient) nameMembers(refs []memberRef, e tg.Entities) []domain.Member {
	members := make([]domain.Member, 0, len(refs))
	for _, ref := range refs {
		key := buildChatID(peerTypeUser, ref.userID)
		members = append(members, domain.Member{ID: key, Name: c.memberName(key, e), Admin: ref.admin})
	}
	return members
}

func (c *gotdClient) memberName(key string, e tg.Entities) string {
	self := c.currentSelf()
	if self != nil && self.ID == key {
		return self.Name
	}
	return c.resolveName(key, e)
}

func usersByID(users []tg.UserClass) map[int64]*tg.User {
	byID := make(map[int64]*tg.User, len(users))
	for _, userClass := range users {
		if user, ok := userClass.(*tg.User); ok {
			byID[user.ID] = user
		}
	}
	return byID
}

var chatParticipantReaders = map[uint32]func(tg.ChatParticipantClass) memberRef{
	tg.ChatParticipantTypeID: func(p tg.ChatParticipantClass) memberRef {
		return memberRef{userID: p.(*tg.ChatParticipant).UserID}
	},
	tg.ChatParticipantCreatorTypeID: func(p tg.ChatParticipantClass) memberRef {
		return memberRef{userID: p.(*tg.ChatParticipantCreator).UserID, admin: true}
	},
	tg.ChatParticipantAdminTypeID: func(p tg.ChatParticipantClass) memberRef {
		return memberRef{userID: p.(*tg.ChatParticipantAdmin).UserID, admin: true}
	},
}

func listChatMembers(ctx context.Context, call peerCall) ([]memberRef, []tg.UserClass, error) {
	full, err := call.api.MessagesGetFullChat(ctx, call.id)
	if err != nil {
		return nil, nil, err
	}
	chatFull, _ := full.FullChat.(*tg.ChatFull)
	participants, ok := chatFull.GetParticipants().(*tg.ChatParticipants)
	if !ok {
		return nil, full.Users, nil
	}
	refs := make([]memberRef, 0, len(participants.Participants))
	for _, participant := range participants.Participants {
		if read, known := chatParticipantReaders[participant.TypeID()]; known {
			refs = append(refs, read(participant))
		}
	}
	return refs, full.Users, nil
}

// channelParticipantReaders: banned and left participants are not members.
var channelParticipantReaders = map[uint32]func(tg.ChannelParticipantClass) memberRef{
	tg.ChannelParticipantTypeID: func(p tg.ChannelParticipantClass) memberRef {
		return memberRef{userID: p.(*tg.ChannelParticipant).UserID}
	},
	tg.ChannelParticipantSelfTypeID: func(p tg.ChannelParticipantClass) memberRef {
		return memberRef{userID: p.(*tg.ChannelParticipantSelf).UserID}
	},
	tg.ChannelParticipantCreatorTypeID: func(p tg.ChannelParticipantClass) memberRef {
		return memberRef{userID: p.(*tg.ChannelParticipantCreator).UserID, admin: true}
	},
	tg.ChannelParticipantAdminTypeID: func(p tg.ChannelParticipantClass) memberRef {
		return memberRef{userID: p.(*tg.ChannelParticipantAdmin).UserID, admin: true}
	},
}

func listChannelMembers(ctx context.Context, call peerCall) ([]memberRef, []tg.UserClass, error) {
	result, err := call.api.ChannelsGetParticipants(ctx, &tg.ChannelsGetParticipantsRequest{
		Channel: &tg.InputChannel{ChannelID: call.id, AccessHash: call.peer.AccessHash},
		Filter:  &tg.ChannelParticipantsRecent{},
		Limit:   maxListedMembers,
	})
	if err != nil {
		return nil, nil, err
	}
	page, ok := result.(*tg.ChannelsChannelParticipants)
	if !ok {
		return nil, nil, nil
	}
	refs := make([]memberRef, 0, len(page.Participants))
	for _, participant := range page.Participants {
		if read, known := channelParticipantReaders[participant.TypeID()]; known {
			refs = append(refs, read(participant))
		}
	}
	return refs, page.Users, nil
}

var archiveFolders = map[bool]int{false: mainFolderID, true: archiveFolderID}

// Archive moves the chat between the main list and the archive folder of the account.
func (c *gotdClient) Archive(ctx context.Context, target domain.Chat, archived bool) error {
	call, err := c.preparePeer(ctx, target.ID)
	if err != nil {
		return err
	}
	peers := []tg.InputFolderPeer{{Peer: call.input, FolderID: archiveFolders[archived]}}
	if _, err := call.api.FoldersEditPeerFolders(ctx, peers); err != nil {
		return fmt.Errorf("erro ao arquivar %s no Telegram: %w", target.ID, err)
	}
	return nil
}
