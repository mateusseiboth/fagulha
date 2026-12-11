package provider

import (
	"slices"
	"sync"

	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
)

// StatusTracker owns the ProviderStatus of one provider and emits "<prefix>.status" on every change.
// The event is sent under the lock so the UI always receives the states in the order they happened.
type StatusTracker struct {
	mu      sync.Mutex
	status  domain.ProviderStatus
	event   string
	emitter domain.Emitter
}

func NewStatusTracker(prefix string, emitter domain.Emitter) *StatusTracker {
	return &StatusTracker{
		status:  domain.ProviderStatus{State: domain.StateDisconnected},
		event:   prefix + ".status",
		emitter: emitter,
	}
}

func (t *StatusTracker) Status() domain.ProviderStatus {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.status
}

func (t *StatusTracker) IsIn(states ...domain.ProviderState) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return slices.Contains(states, t.status.State)
}

// Set replaces state and account.
func (t *StatusTracker) Set(state domain.ProviderState, account *domain.Account) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.apply(domain.ProviderStatus{State: state, Account: account})
}

// Transition moves to state only when the current state is one of from, keeping the account.
// It reports whether the move happened.
func (t *StatusTracker) Transition(state domain.ProviderState, from ...domain.ProviderState) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	if !slices.Contains(from, t.status.State) {
		return false
	}
	t.apply(domain.ProviderStatus{State: state, Account: t.status.Account})
	return true
}

func (t *StatusTracker) apply(next domain.ProviderStatus) {
	if isSameStatus(t.status, next) {
		return
	}
	t.status = next
	t.emitter.Emit(t.event, next)
}

func isSameStatus(a, b domain.ProviderStatus) bool {
	if a.State != b.State || (a.Account == nil) != (b.Account == nil) {
		return false
	}
	return a.Account == nil || *a.Account == *b.Account
}
