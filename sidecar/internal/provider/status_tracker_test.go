package provider_test

import (
	"sync"
	"testing"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/provider"
)

type statusEmitter struct {
	mu       sync.Mutex
	names    []string
	statuses []domain.ProviderStatus
}

func (s *statusEmitter) Emit(name string, data any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.names = append(s.names, name)
	s.statuses = append(s.statuses, data.(domain.ProviderStatus))
}

func TestStatusTrackerStartsDisconnected(t *testing.T) {
	tracker := provider.NewStatusTracker("whatsapp", &statusEmitter{})

	if got := tracker.Status(); got.State != domain.StateDisconnected || got.Account != nil {
		t.Fatalf("status inicial inesperado: %+v", got)
	}
}

func TestStatusTrackerEmitsOnChange(t *testing.T) {
	emitter := &statusEmitter{}
	tracker := provider.NewStatusTracker("telegram", emitter)
	account := &domain.Account{ID: "1", Name: "Eu"}

	tracker.Set(domain.StateConnected, account)

	if len(emitter.names) != 1 || emitter.names[0] != "telegram.status" {
		t.Fatalf("eventos inesperados: %v", emitter.names)
	}
	if got := emitter.statuses[0]; got.State != domain.StateConnected || got.Account.Name != "Eu" {
		t.Fatalf("status emitido inesperado: %+v", got)
	}
}

func TestStatusTrackerDoesNotEmitWhenNothingChanged(t *testing.T) {
	emitter := &statusEmitter{}
	tracker := provider.NewStatusTracker("whatsapp", emitter)

	tracker.Set(domain.StateDisconnected, nil)

	if len(emitter.names) != 0 {
		t.Fatalf("não deveria emitir: %v", emitter.names)
	}
}

func TestStatusTrackerTransitionOnlyFromAllowedStates(t *testing.T) {
	emitter := &statusEmitter{}
	tracker := provider.NewStatusTracker("whatsapp", emitter)

	moved := tracker.Transition(domain.StatePairing, domain.StateConnecting)
	if moved || tracker.Status().State != domain.StateDisconnected {
		t.Fatal("não podia sair de disconnected")
	}

	tracker.Set(domain.StateConnecting, nil)
	moved = tracker.Transition(domain.StatePairing, domain.StateConnecting, domain.StatePairing)

	if !moved || tracker.Status().State != domain.StatePairing {
		t.Fatalf("transição esperada não aconteceu: %+v", tracker.Status())
	}
}

func TestStatusTrackerKeepsAccountWhenTransitioning(t *testing.T) {
	tracker := provider.NewStatusTracker("whatsapp", &statusEmitter{})
	tracker.Set(domain.StateConnected, &domain.Account{ID: "1", Name: "Eu"})

	tracker.Transition(domain.StateConnecting, domain.StateConnected)

	if got := tracker.Status(); got.State != domain.StateConnecting || got.Account == nil {
		t.Fatalf("conta precisa continuar durante a reconexão: %+v", got)
	}
}

func TestStatusTrackerIsIn(t *testing.T) {
	tracker := provider.NewStatusTracker("whatsapp", &statusEmitter{})

	if !tracker.IsIn(domain.StateConnected, domain.StateDisconnected) || tracker.IsIn(domain.StateConnected) {
		t.Fatal("IsIn inesperado")
	}
}
