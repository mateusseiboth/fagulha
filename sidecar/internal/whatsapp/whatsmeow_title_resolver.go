package whatsapp

import (
	"context"
	"log"
	"sync"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/types"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// titleResolver names a chat. An empty title means "keep what the history already has".
type titleResolver struct {
	client     *whatsmeow.Client
	mu         sync.Mutex
	groupNames map[types.JID]string
	strategies map[domain.ChatKind]func(context.Context, types.JID, domain.Message) string
}

func newTitleResolver(client *whatsmeow.Client) *titleResolver {
	r := &titleResolver{client: client, groupNames: map[types.JID]string{}}
	r.strategies = map[domain.ChatKind]func(context.Context, types.JID, domain.Message) string{
		domain.ChatKindDirect: r.resolveDirect,
		domain.ChatKindGroup:  r.resolveGroup,
	}
	return r
}

func (r *titleResolver) resolve(ctx context.Context, chat types.JID, msg domain.Message) string {
	strategy, found := r.strategies[chatKindOf(chat)]
	if !found {
		return ""
	}
	return strategy(ctx, chat, msg)
}

func (r *titleResolver) resolveDirect(ctx context.Context, chat types.JID, msg domain.Message) string {
	contact := r.findContact(ctx, chat)
	return firstNonEmpty(contact.FullName, contact.PushName, contact.BusinessName, buildIncomingName(msg), chat.User)
}

// findContact returns an empty contact before pairing: whatsmeow only opens the contact store of a
// device that has an ID.
func (r *titleResolver) findContact(ctx context.Context, chat types.JID) types.ContactInfo {
	if r.client.Store.ID == nil {
		return types.ContactInfo{}
	}
	contact, err := r.client.Store.Contacts.GetContact(ctx, chat)
	if err != nil {
		log.Printf("[STORE] erro ao ler contato %s: %v", chat, err)
	}
	return contact
}

// buildIncomingName only trusts the push name of the other person: on my own message it is mine.
func buildIncomingName(msg domain.Message) string {
	if msg.FromMe {
		return ""
	}
	return msg.SenderName
}

func (r *titleResolver) resolveGroup(ctx context.Context, chat types.JID, _ domain.Message) string {
	if name, cached := r.cachedGroupName(chat); cached {
		return name
	}
	if !r.client.IsConnected() {
		return ""
	}
	info, err := r.client.GetGroupInfo(ctx, chat)
	if err != nil {
		log.Printf("[SERVICE] erro ao ler dados do grupo %s: %v", chat, err)
		return ""
	}
	r.cacheGroupName(chat, info.Name)
	return info.Name
}

func (r *titleResolver) cachedGroupName(chat types.JID) (string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	name, found := r.groupNames[chat]
	return name, found
}

func (r *titleResolver) cacheGroupName(chat types.JID, name string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.groupNames[chat] = name
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
