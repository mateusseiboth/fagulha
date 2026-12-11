package whatsapp

import (
	"context"
	"fmt"
	"log"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/types"
)

// whatsmeowContactBook reads names from the whatsmeow store. Before pairing the device has no ID and
// whatsmeow keeps its stores closed, so every lookup answers empty.
type whatsmeowContactBook struct {
	client *whatsmeow.Client
}

func (b whatsmeowContactBook) findContact(ctx context.Context, jid types.JID) types.ContactInfo {
	if b.client.Store.ID == nil {
		return types.ContactInfo{}
	}
	contact, err := b.client.Store.Contacts.GetContact(ctx, jid)
	if err != nil {
		log.Printf("[STORE] erro ao ler contato %s: %v", jid, err)
	}
	return contact
}

func (b whatsmeowContactBook) findAltJID(ctx context.Context, jid types.JID) types.JID {
	if b.client.Store.ID == nil {
		return types.EmptyJID
	}
	alt, err := b.client.Store.GetAltJID(ctx, jid)
	if err != nil {
		log.Printf("[STORE] erro ao ler par LID/número de %s: %v", jid, err)
		return types.EmptyJID
	}
	return alt
}

func (b whatsmeowContactBook) fetchGroupName(ctx context.Context, jid types.JID) (string, error) {
	if !b.client.IsConnected() {
		return "", errGroupOffline
	}
	info, err := b.client.GetGroupInfo(ctx, jid)
	if err != nil {
		return "", fmt.Errorf("erro ao ler dados do grupo %s: %w", jid, err)
	}
	return info.Name, nil
}
