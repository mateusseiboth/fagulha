package whatsapp

import (
	"context"
	"errors"
	"log"
	"sync"

	"go.mau.fi/whatsmeow/types"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

const (
	groupFallbackTitle   = "Grupo"
	channelFallbackTitle = "Canal"
)

// errGroupOffline means the group name could only come from the network, which is not connected.
var errGroupOffline = errors.New("grupo sem nome em cache e sem conexão")

// contactBook is the part of the whatsmeow store names come from. Newer chats come with a LID
// (anonymous id, "...@lid"), so every lookup also tries the phone number paired with it.
type contactBook interface {
	findContact(ctx context.Context, jid types.JID) types.ContactInfo
	// findAltJID maps LID -> phone number and back; empty JID when the pair is unknown.
	findAltJID(ctx context.Context, jid types.JID) types.JID
}

type groupSource interface {
	fetchGroupName(ctx context.Context, jid types.JID) (string, error)
}

type titleStrategy func(ctx context.Context, jid types.JID, hint string) (string, bool)

// contactNamePickers, in priority order: the name saved in the phone book, then the profile name the
// person chose, then the verified business name.
var contactNamePickers = []func(types.ContactInfo) string{
	func(c types.ContactInfo) string { return c.FullName },
	func(c types.ContactInfo) string { return c.FirstName },
	func(c types.ContactInfo) string { return c.PushName },
	func(c types.ContactInfo) string { return c.BusinessName },
}

// nameResolver gives every chat and sender a name that is never empty. A made-up name (the number,
// "Grupo") is flagged as fallback so it never replaces a real one in the history.
type nameResolver struct {
	contacts   contactBook
	groups     groupSource
	ownName    func() string
	strategies map[domain.ChatKind]titleStrategy

	mu         sync.Mutex
	groupNames map[types.JID]string
}

func newNameResolver(contacts contactBook, groups groupSource, ownName func() string) *nameResolver {
	r := &nameResolver{contacts: contacts, groups: groups, ownName: ownName, groupNames: map[types.JID]string{}}
	r.strategies = map[domain.ChatKind]titleStrategy{
		domain.ChatKindDirect:  r.resolvePerson,
		domain.ChatKindGroup:   r.resolveGroup,
		domain.ChatKindChannel: resolveChannel,
	}
	return r
}

// resolveChat names a chat; hint is a name that came with the message or the history sync.
func (r *nameResolver) resolveChat(ctx context.Context, chat types.JID, hint string) history.ChatInfo {
	jid := r.canonicalChat(ctx, chat)
	kind := chatKindOf(jid)
	title, isFallback := r.strategies[kind](ctx, jid, hint)
	return history.ChatInfo{ID: jid.String(), Title: title, Kind: kind, IsFallbackTitle: isFallback}
}

// canonicalChat is the id a chat is stored under. WhatsApp sends the same person by the LID or by the
// phone number; with the pair known it is always the phone, so the two never become two chats.
func (r *nameResolver) canonicalChat(ctx context.Context, chat types.JID) types.JID {
	jid := chat.ToNonAD()
	if jid.Server != types.HiddenUserServer {
		return jid
	}
	alt := r.contacts.findAltJID(ctx, jid).ToNonAD()
	if alt.Server != types.DefaultUserServer {
		return jid
	}
	return alt
}

// resolveSender names who sent a message: me, or the person by the same rules as a direct chat.
func (r *nameResolver) resolveSender(ctx context.Context, info types.MessageInfo) string {
	if info.IsFromMe {
		return r.ownName()
	}
	name, _ := r.resolvePerson(ctx, info.Sender.ToNonAD(), info.PushName)
	return name
}

func (r *nameResolver) resolvePerson(ctx context.Context, jid types.JID, hint string) (string, bool) {
	ids := r.identitiesOf(ctx, jid)
	contacts := make([]types.ContactInfo, 0, len(ids))
	for _, id := range ids {
		contacts = append(contacts, r.contacts.findContact(ctx, id))
	}
	if name := pickContactName(contacts); name != "" {
		return name, false
	}
	if hint != "" {
		return hint, false
	}
	return buildFallbackName(ids, contacts), true
}

// identitiesOf returns the JID and, when known, its LID or phone number pair.
func (r *nameResolver) identitiesOf(ctx context.Context, jid types.JID) []types.JID {
	alt := r.contacts.findAltJID(ctx, jid)
	if alt.IsEmpty() {
		return []types.JID{jid}
	}
	return []types.JID{jid, alt.ToNonAD()}
}

func pickContactName(contacts []types.ContactInfo) string {
	for _, pick := range contactNamePickers {
		for _, contact := range contacts {
			if name := pick(contact); name != "" {
				return name
			}
		}
	}
	return ""
}

// buildFallbackName: the formatted phone number when known; for a LID without number, the masked
// number WhatsApp gives for group members, and at last the LID itself.
func buildFallbackName(ids []types.JID, contacts []types.ContactInfo) string {
	for _, id := range ids {
		if id.Server == types.DefaultUserServer {
			return formatPhone(id.User)
		}
	}
	for _, contact := range contacts {
		if contact.RedactedPhone != "" {
			return contact.RedactedPhone
		}
	}
	return ids[0].User
}

func (r *nameResolver) resolveGroup(ctx context.Context, jid types.JID, hint string) (string, bool) {
	if name := r.cachedGroupName(jid); name != "" {
		return name, false
	}
	if hint != "" {
		r.rememberGroup(jid, hint)
		return hint, false
	}
	name, err := r.groups.fetchGroupName(ctx, jid)
	if err != nil && !errors.Is(err, errGroupOffline) {
		log.Printf("[SERVICE] erro ao ler nome do grupo %s: %v", jid, err)
	}
	if name == "" {
		return groupFallbackTitle, true
	}
	r.rememberGroup(jid, name)
	return name, false
}

func resolveChannel(_ context.Context, _ types.JID, hint string) (string, bool) {
	if hint == "" {
		return channelFallbackTitle, true
	}
	return hint, false
}

func (r *nameResolver) cachedGroupName(jid types.JID) string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.groupNames[jid]
}

// rememberGroup keeps the latest name of a group (history sync, group info, joined group events).
func (r *nameResolver) rememberGroup(jid types.JID, name string) {
	if name == "" {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.groupNames[jid.ToNonAD()] = name
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
