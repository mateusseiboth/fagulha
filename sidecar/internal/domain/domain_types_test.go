package domain_test

import (
	"encoding/json"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

func TestMessageOmitsAbsentOptionalFields(t *testing.T) {
	msg := domain.Message{ID: "m1", ChatID: "c1", SenderID: "s1", SenderName: "Ana", Timestamp: 1000}

	got := marshal(t, msg)

	want := `{"id":"m1","chatId":"c1","senderId":"s1","senderName":"Ana","fromMe":false,"timestamp":1000}`
	assertJSON(t, got, want)
}

func TestMessageKeepsPresentOptionalFields(t *testing.T) {
	msg := domain.Message{
		ID: "m2", ChatID: "c1", SenderID: "s1", SenderName: "Ana", FromMe: true, Timestamp: 2000,
		Text:    "oi",
		ReplyTo: &domain.ReplyTo{ID: "m1"},
		Media:   &domain.Media{Kind: domain.MediaKindImage, Mime: "image/jpeg"},
	}

	got := marshal(t, msg)

	want := `{"id":"m2","chatId":"c1","senderId":"s1","senderName":"Ana","fromMe":true,"timestamp":2000,` +
		`"text":"oi","replyTo":{"id":"m1"},"media":{"kind":"image","mime":"image/jpeg"}}`
	assertJSON(t, got, want)
}

func TestChatAlwaysCarriesUnreadAndOmitsLastMessage(t *testing.T) {
	chat := domain.Chat{ID: "c1", Title: "Grupo", Kind: domain.ChatKindGroup}

	assertJSON(t, marshal(t, chat), `{"id":"c1","title":"Grupo","kind":"group","unread":0}`)
}

func TestProviderStatusOmitsAccountWhenAbsent(t *testing.T) {
	status := domain.ProviderStatus{State: domain.StateDisconnected}

	assertJSON(t, marshal(t, status), `{"state":"disconnected"}`)
}

func TestProviderStatusCarriesAccount(t *testing.T) {
	status := domain.ProviderStatus{State: domain.StateConnected, Account: &domain.Account{ID: "1", Name: "Eu"}}

	assertJSON(t, marshal(t, status), `{"state":"connected","account":{"id":"1","name":"Eu"}}`)
}

func marshal(t *testing.T, value any) string {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("erro ao serializar: %v", err)
	}
	return string(raw)
}

func assertJSON(t *testing.T, got, want string) {
	t.Helper()
	if got != want {
		t.Fatalf("json diferente\n got: %s\nwant: %s", got, want)
	}
}
