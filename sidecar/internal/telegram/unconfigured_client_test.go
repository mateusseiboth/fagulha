package telegram

import (
	"context"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
	"github.com/mateusseiboth/fagulha/sidecar/internal/testkit"
)

func TestUnconfiguredClientExplainsWhatToConfigure(t *testing.T) {
	client := newUnconfiguredClient(testkit.NewDatabase(t))
	ctx := context.Background()

	_, errSession := client.HasSession(ctx)
	errStart := client.Start(ctx)
	_, errCode := client.SendCode(ctx, "+55")
	_, errSend := client.SendText(ctx, chat.OutgoingText{})
	errRead := client.MarkRead(ctx, domain.Message{})

	for _, err := range []error{errSession, errStart, errCode, errSend, errRead} {
		testkit.AssertCode(t, err, protocol.CodeAuthRequired)
	}
}

func TestUnconfiguredClientLogoutAndCloseAreSafe(t *testing.T) {
	client := newUnconfiguredClient(testkit.NewDatabase(t))

	if err := client.Logout(context.Background()); err != nil {
		t.Fatalf("logout falhou: %v", err)
	}
	if err := client.Close(); err != nil {
		t.Fatalf("close falhou: %v", err)
	}
}

func TestProviderWithoutCredentialsAnswersAuthRequiredOnLogin(t *testing.T) {
	chats, emitter := testkit.NewChatService(t, "telegram")
	p := newTelegramProvider(newUnconfiguredClient(testkit.NewDatabase(t)), chats, emitter)

	testkit.AssertCode(t, callErr(p, "connect", ""), protocol.CodeAuthRequired)
	testkit.AssertCode(t, callErr(p, "login.phone", `{"phone":"+5511999999999"}`), protocol.CodeAuthRequired)
	if state(t, p) != domain.StateDisconnected {
		t.Fatal("sem credenciais continua disconnected")
	}
}
