package whatsapp

import (
	"context"
	"errors"
	"testing"

	"go.mau.fi/whatsmeow/types"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
)

var (
	anaLID  = types.NewJID("208000000000001", types.HiddenUserServer)
	anaPN   = types.NewJID("5567999998888", types.DefaultUserServer)
	errDown = errors.New("sem conexão")
)

// fakeContactBook is the whatsmeow store in memory: contacts and LID <-> number pairs.
type fakeContactBook struct {
	contacts map[types.JID]types.ContactInfo
	alts     map[types.JID]types.JID
}

func (f *fakeContactBook) findContact(_ context.Context, jid types.JID) types.ContactInfo {
	return f.contacts[jid]
}

func (f *fakeContactBook) findAltJID(_ context.Context, jid types.JID) types.JID {
	return f.alts[jid]
}

type fakeGroupSource struct {
	names map[types.JID]string
	calls int
}

func (f *fakeGroupSource) fetchGroupName(_ context.Context, jid types.JID) (string, error) {
	f.calls++
	name, found := f.names[jid]
	if !found {
		return "", errDown
	}
	return name, nil
}

func newResolver(contacts map[types.JID]types.ContactInfo) (*nameResolver, *fakeGroupSource) {
	book := &fakeContactBook{
		contacts: contacts,
		alts:     map[types.JID]types.JID{anaLID: anaPN, anaPN: anaLID},
	}
	groups := &fakeGroupSource{names: map[types.JID]string{}}
	return newNameResolver(book, groups, func() string { return "Eu" }), groups
}

// A mesma pessoa chega pelo LID ou pelo telefone: com o par conhecido, a conversa é sempre a do
// telefone, senão vira duas na lista.
func TestLIDChatIsDirectNamedByPhoneContactAndKeptUnderThePhone(t *testing.T) {
	resolver, _ := newResolver(map[types.JID]types.ContactInfo{anaPN: {Found: true, FullName: "Ana Paula"}})

	got := resolver.resolveChat(context.Background(), anaLID, "")

	want := history.ChatInfo{ID: anaPN.String(), Title: "Ana Paula", Kind: domain.ChatKindDirect}
	if got != want {
		t.Fatalf("chat LID inesperado: %+v", got)
	}
}

func TestPersonNameFollowsAgendaPushBusinessHintNumber(t *testing.T) {
	cases := []struct {
		name     string
		contacts map[types.JID]types.ContactInfo
		hint     string
		want     string
		fallback bool
	}{
		{"agenda vence tudo", map[types.JID]types.ContactInfo{
			anaLID: {PushName: "aninha", BusinessName: "Loja"}, anaPN: {FullName: "Ana Paula"},
		}, "Ana msg", "Ana Paula", false},
		{"primeiro nome sem nome completo", map[types.JID]types.ContactInfo{
			anaPN: {FirstName: "Ana", PushName: "aninha"},
		}, "", "Ana", false},
		{"push name pelo LID", map[types.JID]types.ContactInfo{
			anaLID: {PushName: "aninha", BusinessName: "Loja"},
		}, "Ana msg", "aninha", false},
		{"nome comercial", map[types.JID]types.ContactInfo{anaPN: {BusinessName: "Loja da Ana"}}, "Ana msg", "Loja da Ana", false},
		{"nome que veio na mensagem", nil, "Ana msg", "Ana msg", false},
		{"número formatado", nil, "", "+55 67 99999-8888", true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			resolver, _ := newResolver(c.contacts)

			title, fallback := resolver.resolvePerson(context.Background(), anaLID, c.hint)

			if title != c.want || fallback != c.fallback {
				t.Fatalf("nome %q (reserva %v), esperava %q (%v)", title, fallback, c.want, c.fallback)
			}
		})
	}
}

func TestLIDWithoutNumberFallsBackToRedactedPhoneThenLID(t *testing.T) {
	stranger := types.NewJID("208999", types.HiddenUserServer)
	resolver, _ := newResolver(map[types.JID]types.ContactInfo{})
	title, fallback := resolver.resolvePerson(context.Background(), stranger, "")
	if title != "208999" || !fallback {
		t.Fatalf("LID desconhecido precisa de algum nome: %q", title)
	}

	resolver, _ = newResolver(map[types.JID]types.ContactInfo{stranger: {RedactedPhone: "+55∙∙∙∙∙∙88"}})
	title, _ = resolver.resolvePerson(context.Background(), stranger, "")
	if title != "+55∙∙∙∙∙∙88" {
		t.Fatalf("número mascarado esperado: %q", title)
	}
}

func TestDeviceSuffixIsIgnoredWhenResolving(t *testing.T) {
	resolver, _ := newResolver(map[types.JID]types.ContactInfo{anaPN: {FullName: "Ana Paula"}})
	device := anaPN
	device.Device = 7

	got := resolver.resolveChat(context.Background(), device, "")

	if got.ID != anaPN.String() || got.Title != "Ana Paula" {
		t.Fatalf("aparelho no JID atrapalhou: %+v", got)
	}
}

func TestGroupNameComesFromCacheHintOrNetwork(t *testing.T) {
	resolver, groups := newResolver(nil)
	ctx := context.Background()

	fromHint := resolver.resolveChat(ctx, groupJID, "Família")
	cached := resolver.resolveChat(ctx, groupJID, "")
	if fromHint.Title != "Família" || cached.Title != "Família" || groups.calls != 0 {
		t.Fatalf("nome do grupo precisa vir do cache: %+v / %+v (%d)", fromHint, cached, groups.calls)
	}

	other := types.NewJID("120363999", types.GroupServer)
	groups.names[other] = "Trabalho"
	if got := resolver.resolveChat(ctx, other, ""); got.Title != "Trabalho" || got.Kind != domain.ChatKindGroup {
		t.Fatalf("nome do grupo pela rede: %+v", got)
	}
}

func TestGroupWithoutNameGetsFallback(t *testing.T) {
	resolver, _ := newResolver(nil)

	got := resolver.resolveChat(context.Background(), groupJID, "")

	if got.Title != "Grupo" || !got.IsFallbackTitle {
		t.Fatalf("grupo sem nome precisa de título reserva: %+v", got)
	}
}

func TestRememberGroupUpdatesCache(t *testing.T) {
	resolver, _ := newResolver(nil)
	resolver.rememberGroup(groupJID, "Antigo")
	resolver.rememberGroup(groupJID, "Novo")

	if got := resolver.resolveChat(context.Background(), groupJID, ""); got.Title != "Novo" {
		t.Fatalf("nome novo do grupo não entrou no cache: %+v", got)
	}
}

func TestChannelUsesHintOrFallback(t *testing.T) {
	resolver, _ := newResolver(nil)
	channel := types.NewJID("123", types.NewsletterServer)

	named := resolver.resolveChat(context.Background(), channel, "Notícias")
	unnamed := resolver.resolveChat(context.Background(), channel, "")

	if named.Title != "Notícias" || unnamed.Title != "Canal" || !unnamed.IsFallbackTitle {
		t.Fatalf("canal inesperado: %+v / %+v", named, unnamed)
	}
}

func TestSenderNameOfOwnMessageIsAccountName(t *testing.T) {
	resolver, _ := newResolver(map[types.JID]types.ContactInfo{anaPN: {FullName: "Ana Paula"}})
	info := types.MessageInfo{MessageSource: types.MessageSource{Sender: anaPN, IsFromMe: true}, PushName: "Eu mesmo"}

	if got := resolver.resolveSender(context.Background(), info); got != "Eu" {
		t.Fatalf("remetente da própria mensagem: %q", got)
	}
}

func TestSenderNameInGroupUsesResolverWithPushNameHint(t *testing.T) {
	resolver, _ := newResolver(map[types.JID]types.ContactInfo{})
	info := types.MessageInfo{MessageSource: types.MessageSource{Chat: groupJID, Sender: anaLID, IsGroup: true}, PushName: "Ana msg"}

	if got := resolver.resolveSender(context.Background(), info); got != "Ana msg" {
		t.Fatalf("remetente no grupo: %q", got)
	}
	info.PushName = ""
	if got := resolver.resolveSender(context.Background(), info); got != "+55 67 99999-8888" {
		t.Fatalf("remetente sem nome precisa do número: %q", got)
	}
}

func TestFormatPhone(t *testing.T) {
	cases := map[string]string{
		"5567999998888": "+55 67 99999-8888",
		"556733334444":  "+55 67 3333-4444",
		"14155550123":   "+14155550123",
		"551199":        "+551199",
		"":              "",
	}
	for raw, want := range cases {
		if got := formatPhone(raw); got != want {
			t.Errorf("formatPhone(%q) = %q, esperava %q", raw, got, want)
		}
	}
}

func TestCanonicalChatPrefersThePhoneOfAKnownLID(t *testing.T) {
	resolver, _ := newResolver(nil)
	unknownLID := types.NewJID("208000000000009", types.HiddenUserServer)
	group := types.NewJID("120363000000000001", types.GroupServer)
	cases := map[types.JID]types.JID{
		anaLID:     anaPN,
		anaPN:      anaPN,
		unknownLID: unknownLID,
		group:      group,
	}

	for jid, want := range cases {
		if got := resolver.canonicalChat(context.Background(), jid); got != want {
			t.Fatalf("%s: esperava %s, veio %s", jid, want, got)
		}
	}
}
