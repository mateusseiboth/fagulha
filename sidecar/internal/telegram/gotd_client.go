package telegram

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/binary"
	"errors"
	"fmt"
	"log"
	"runtime"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gotd/td/telegram"
	"github.com/gotd/td/telegram/auth"
	"github.com/gotd/td/telegram/updates"
	"github.com/gotd/td/tg"
	"github.com/gotd/td/tgerr"

	"github.com/mateusseiboth/fagulha/sidecar/internal/chat"
	"github.com/mateusseiboth/fagulha/sidecar/internal/domain"
	"github.com/mateusseiboth/fagulha/sidecar/internal/history"
	"github.com/mateusseiboth/fagulha/sidecar/internal/protocol"
)

const (
	dialogLimit = 100
	appVersion  = "0.1.0"
	// gotd keeps retrying while offline; past this the user gets an answer instead of a spinner.
	startTimeout = 30 * time.Second
)

// rpcErrors maps Telegram error types to the login outcomes the provider understands.
var rpcErrors = []struct {
	types  []string
	target error
}{
	{[]string{"PHONE_NUMBER_INVALID", "PHONE_NUMBER_BANNED", "PHONE_NUMBER_FLOOD"}, ErrInvalidPhone},
	{[]string{"PHONE_CODE_INVALID", "PHONE_CODE_EXPIRED", "PHONE_CODE_EMPTY"}, ErrInvalidCode},
	{[]string{"PASSWORD_HASH_INVALID"}, ErrInvalidPassword},
}

func translateRPCError(err error) error {
	for _, candidate := range rpcErrors {
		if tgerr.Is(err, candidate.types...) {
			return fmt.Errorf("%w: %w", candidate.target, err)
		}
	}
	return err
}

// gotdRun is one life of the gotd connection: gotd only works inside client.Run, so the adapter keeps
// the loop alive on a goroutine between Start and stop.
type gotdRun struct {
	client     *telegram.Client
	gaps       *updates.Manager
	ctx        context.Context
	cancel     context.CancelFunc
	ready      chan struct{}
	done       chan struct{}
	authorized chan struct{}
	authOnce   sync.Once
	err        error
}

func (r *gotdRun) markAuthorized() {
	r.authOnce.Do(func() { close(r.authorized) })
}

func (r *gotdRun) isAuthorized() bool {
	select {
	case <-r.authorized:
		return true
	default:
		return false
	}
}

type gotdClient struct {
	credentials Credentials
	db          *sql.DB
	sessions    *sessionStore
	peers       *peerStore
	dispatcher  tg.UpdateDispatcher
	// available starts false: nobody sees me online before the app says I am at the computer.
	available atomic.Bool

	mu       sync.Mutex
	run      *gotdRun
	self     *domain.Account
	listener Listener
	names    map[string]string
	stickers stickerCache
}

func newGotdClient(ctx context.Context, db *sql.DB, credentials Credentials) (*gotdClient, error) {
	sessions := newSessionStoreFromDB(db)
	peers := newPeerStoreFromDB(db)
	if err := sessions.Migrate(ctx); err != nil {
		return nil, err
	}
	if err := peers.Migrate(ctx); err != nil {
		return nil, err
	}
	c := &gotdClient{
		credentials: credentials,
		db:          db,
		sessions:    sessions,
		peers:       peers,
		dispatcher:  tg.NewUpdateDispatcher(),
		listener:    noopListener{},
		names:       map[string]string{},
	}
	c.dispatcher.OnNewMessage(c.handleNewMessage)
	c.dispatcher.OnNewChannelMessage(c.handleNewChannelMessage)
	c.registerActivityHandlers()
	return c, nil
}

func (c *gotdClient) SetListener(listener Listener) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.listener = listener
}

func (c *gotdClient) currentListener() Listener {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.listener
}

func (c *gotdClient) currentSelf() *domain.Account {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.self
}

func (c *gotdClient) selfID() string {
	self := c.currentSelf()
	if self == nil {
		return ""
	}
	return self.ID
}

func (c *gotdClient) setSelf(account *domain.Account) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.self = account
}

func (c *gotdClient) currentRun() (*gotdRun, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.run == nil {
		return nil, ErrNotRunning
	}
	return c.run, nil
}

func (c *gotdClient) HasSession(ctx context.Context) (bool, error) {
	return c.sessions.HasSession(ctx)
}

func (c *gotdClient) Start(ctx context.Context) error {
	run, started := c.claimRun()
	if !started {
		return nil
	}
	go c.execute(run)
	return c.awaitStart(ctx, run, startTimeout)
}

func (c *gotdClient) awaitStart(ctx context.Context, run *gotdRun, timeout time.Duration) error {
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-run.ready:
		return nil
	case <-run.done:
		return fmt.Errorf("erro ao conectar ao Telegram: %w", run.err)
	case <-timer.C:
		c.stop()
		return fmt.Errorf("tempo esgotado ao conectar ao Telegram: %w", ErrStartTimeout)
	case <-ctx.Done():
		c.stop()
		return fmt.Errorf("conexão com o Telegram cancelada: %w", ctx.Err())
	}
}

// claimRun creates the run unless one is already alive; started tells whether the caller owns it.
func (c *gotdClient) claimRun() (*gotdRun, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.run != nil {
		return c.run, false
	}
	c.run = c.buildRun()
	return c.run, true
}

func (c *gotdClient) buildRun() *gotdRun {
	ctx, cancel := context.WithCancel(context.Background())
	gaps := updates.New(updates.Config{Handler: c.dispatcher})
	client := telegram.NewClient(c.credentials.APIID, c.credentials.APIHash, telegram.Options{
		SessionStorage: c.sessions,
		UpdateHandler:  gaps,
		Device: telegram.DeviceConfig{
			DeviceModel:   "Fagulha",
			SystemVersion: runtime.GOOS,
			AppVersion:    appVersion,
		},
	})
	return &gotdRun{
		client:     client,
		gaps:       gaps,
		ctx:        ctx,
		cancel:     cancel,
		ready:      make(chan struct{}),
		done:       make(chan struct{}),
		authorized: make(chan struct{}),
	}
}

func (c *gotdClient) execute(run *gotdRun) {
	run.err = run.client.Run(run.ctx, func(ctx context.Context) error {
		close(run.ready)
		return c.followUpdates(ctx, run)
	})
	close(run.done)
	c.releaseRun(run)
	if run.ctx.Err() != nil {
		return
	}
	log.Printf("[SERVICE] cliente do Telegram parou: %v", run.err)
	c.currentListener().OnStopped(run.err)
}

// followUpdates waits for an authorized account, because the updates manager needs its id.
func (c *gotdClient) followUpdates(ctx context.Context, run *gotdRun) error {
	select {
	case <-run.authorized:
	case <-ctx.Done():
		return ctx.Err()
	}
	_, selfID, err := parseChatID(c.selfID())
	if err != nil {
		return fmt.Errorf("erro ao ler conta do Telegram: %w", err)
	}
	go c.keepPresence(ctx, run.client.API())
	return run.gaps.Run(ctx, run.client.API(), selfID, updates.AuthOptions{})
}

func (c *gotdClient) releaseRun(run *gotdRun) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.run == run {
		c.run = nil
	}
}

func (c *gotdClient) stop() {
	run, err := c.currentRun()
	if err != nil {
		return
	}
	run.cancel()
	<-run.done
	c.releaseRun(run)
}

func (c *gotdClient) AuthStatus(ctx context.Context) (*domain.Account, error) {
	run, err := c.currentRun()
	if err != nil {
		return nil, err
	}
	status, err := run.client.Auth().Status(ctx)
	if err != nil {
		return nil, fmt.Errorf("erro ao verificar sessão do Telegram: %w", err)
	}
	if !status.Authorized {
		return nil, nil
	}
	return c.authorize(run, status.User), nil
}

func (c *gotdClient) SendCode(ctx context.Context, phone string) (string, error) {
	run, err := c.currentRun()
	if err != nil {
		return "", err
	}
	sent, err := run.client.Auth().SendCode(ctx, phone, auth.SendCodeOptions{})
	if err != nil {
		return "", fmt.Errorf("erro ao pedir código do Telegram: %w", translateRPCError(err))
	}
	code, ok := sent.(*tg.AuthSentCode)
	if !ok {
		return "", fmt.Errorf("resposta inesperada ao pedir código do Telegram: %T", sent)
	}
	return code.PhoneCodeHash, nil
}

func (c *gotdClient) SignIn(ctx context.Context, phone, code, codeHash string) (*domain.Account, error) {
	run, err := c.currentRun()
	if err != nil {
		return nil, err
	}
	authorization, err := run.client.Auth().SignIn(ctx, phone, code, codeHash)
	if errors.Is(err, auth.ErrPasswordAuthNeeded) {
		return nil, ErrPasswordNeeded
	}
	var signUp *auth.SignUpRequired
	if errors.As(err, &signUp) {
		return nil, ErrSignUpRequired
	}
	if err != nil {
		return nil, fmt.Errorf("erro ao entrar no Telegram: %w", translateRPCError(err))
	}
	return c.authorizeWith(run, authorization)
}

func (c *gotdClient) CheckPassword(ctx context.Context, password string) (*domain.Account, error) {
	run, err := c.currentRun()
	if err != nil {
		return nil, err
	}
	authorization, err := run.client.Auth().Password(ctx, password)
	if errors.Is(err, auth.ErrPasswordInvalid) {
		return nil, ErrInvalidPassword
	}
	if err != nil {
		return nil, fmt.Errorf("erro ao validar senha do Telegram: %w", translateRPCError(err))
	}
	return c.authorizeWith(run, authorization)
}

func (c *gotdClient) authorizeWith(run *gotdRun, authorization *tg.AuthAuthorization) (*domain.Account, error) {
	user, ok := authorization.User.(*tg.User)
	if !ok {
		return nil, fmt.Errorf("resposta inesperada ao entrar no Telegram: %T", authorization.User)
	}
	return c.authorize(run, user), nil
}

func (c *gotdClient) authorize(run *gotdRun, user *tg.User) *domain.Account {
	account := buildAccount(user)
	c.setSelf(account)
	run.markAuthorized()
	return account
}

func buildAccount(user *tg.User) *domain.Account {
	return &domain.Account{ID: buildChatID(peerTypeUser, user.ID), Name: buildUserName(user)}
}

// Logout ends the session on the server when there is one, and always forgets it locally: keeping
// the keys of an account the user asked to leave is worse than a failed remote call.
func (c *gotdClient) Logout(ctx context.Context) error {
	c.logoutRemote(ctx)
	c.stop()
	c.setSelf(nil)
	if err := c.sessions.Clear(ctx); err != nil {
		return err
	}
	return c.peers.Clear(ctx)
}

func (c *gotdClient) logoutRemote(ctx context.Context) {
	run, err := c.currentRun()
	if err != nil || !run.isAuthorized() {
		return
	}
	if _, err := run.client.API().AuthLogOut(ctx); err != nil {
		log.Printf("[SERVICE] erro ao encerrar sessão no servidor do Telegram: %v", err)
	}
}

// dialogFolders: the main list and the archive; Telegram lists each folder apart.
var dialogFolders = []func(*tg.MessagesGetDialogsRequest){
	func(*tg.MessagesGetDialogsRequest) {},
	func(request *tg.MessagesGetDialogsRequest) { request.SetFolderID(archiveFolderID) },
}

func (c *gotdClient) FetchDialogs(ctx context.Context) ([]Dialog, error) {
	run, err := c.currentRun()
	if err != nil {
		return nil, err
	}
	all := []Dialog{}
	for _, inFolder := range dialogFolders {
		dialogs, err := c.fetchDialogFolder(ctx, run, inFolder)
		if err != nil {
			return nil, err
		}
		all = append(all, dialogs...)
	}
	return all, nil
}

func (c *gotdClient) fetchDialogFolder(ctx context.Context, run *gotdRun, inFolder func(*tg.MessagesGetDialogsRequest)) ([]Dialog, error) {
	request := &tg.MessagesGetDialogsRequest{OffsetPeer: &tg.InputPeerEmpty{}, Limit: dialogLimit}
	inFolder(request)
	result, err := run.client.API().MessagesGetDialogs(ctx, request)
	if err != nil {
		return nil, fmt.Errorf("erro ao listar conversas do Telegram: %w", err)
	}
	dialogs, modified := result.AsModified()
	if !modified {
		return nil, nil
	}
	entities := entitiesOf(dialogs)
	c.savePeers(ctx, entities)
	return translateDialogs(dialogs.GetDialogs(), dialogs.GetMessages(), entities, c.currentSelf()), nil
}

func (c *gotdClient) FetchHistory(ctx context.Context, chatID, beforeID string, limit int) ([]domain.Message, error) {
	run, err := c.currentRun()
	if err != nil {
		return nil, err
	}
	peer, err := c.findPeer(ctx, chatID)
	if err != nil {
		return nil, err
	}
	inputPeer, err := buildInputPeer(peer)
	if err != nil {
		return nil, err
	}
	result, err := run.client.API().MessagesGetHistory(ctx, &tg.MessagesGetHistoryRequest{
		Peer:     inputPeer,
		OffsetID: parseMessageID(beforeID),
		Limit:    limit,
	})
	if err != nil {
		return nil, fmt.Errorf("erro ao buscar histórico do Telegram: %w", err)
	}
	messages, modified := result.AsModified()
	if !modified {
		return nil, nil
	}
	entities := entitiesOf(messages)
	c.savePeers(ctx, entities)
	return translateMessages(messages.GetMessages(), entities, c.currentSelf()), nil
}

func (c *gotdClient) SendText(ctx context.Context, text chat.OutgoingText) (chat.SentMessage, error) {
	run, err := c.currentRun()
	if err != nil {
		return chat.SentMessage{}, err
	}
	peer, err := c.findPeer(ctx, text.ChatID)
	if err != nil {
		return chat.SentMessage{}, err
	}
	request, err := buildSendRequest(peer, text)
	if err != nil {
		return chat.SentMessage{}, err
	}
	result, err := run.client.API().MessagesSendMessage(ctx, request)
	if err != nil {
		return chat.SentMessage{}, fmt.Errorf("erro ao enviar mensagem pelo Telegram: %w", err)
	}
	return c.buildSent(peer, result)
}

func buildSendRequest(peer peerRecord, text chat.OutgoingText) (*tg.MessagesSendMessageRequest, error) {
	inputPeer, err := buildInputPeer(peer)
	if err != nil {
		return nil, err
	}
	randomID, err := buildRandomID()
	if err != nil {
		return nil, err
	}
	request := &tg.MessagesSendMessageRequest{Peer: inputPeer, Message: text.Text, RandomID: randomID}
	if text.ReplyTo != nil {
		request.SetReplyTo(&tg.InputReplyToMessage{ReplyToMsgID: parseMessageID(text.ReplyTo.ID)})
	}
	return request, nil
}

func buildRandomID() (int64, error) {
	var raw [8]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return 0, fmt.Errorf("erro ao gerar id aleatório: %w", err)
	}
	return int64(binary.LittleEndian.Uint64(raw[:])), nil
}

// resolveTimestamp uses the local clock when Telegram only confirmed the id.
func resolveTimestamp(date int) int64 {
	if date == 0 {
		return time.Now().UnixMilli()
	}
	return int64(date) * 1000
}

var historyReaders = map[string]func(context.Context, *tg.Client, peerRecord, int) error{
	peerTypeUser:    readPrivateHistory,
	peerTypeChat:    readPrivateHistory,
	peerTypeChannel: readChannelHistory,
}

func (c *gotdClient) MarkRead(ctx context.Context, msg domain.Message) error {
	run, err := c.currentRun()
	if err != nil {
		return err
	}
	peer, err := c.findPeer(ctx, msg.ChatID)
	if err != nil {
		return err
	}
	peerType, _, err := parseChatID(peer.ChatID)
	if err != nil {
		return err
	}
	if err := historyReaders[peerType](ctx, run.client.API(), peer, parseMessageID(msg.ID)); err != nil {
		return fmt.Errorf("erro ao marcar como lida no Telegram: %w", err)
	}
	return nil
}

func readPrivateHistory(ctx context.Context, api *tg.Client, peer peerRecord, maxID int) error {
	inputPeer, err := buildInputPeer(peer)
	if err != nil {
		return err
	}
	_, err = api.MessagesReadHistory(ctx, &tg.MessagesReadHistoryRequest{Peer: inputPeer, MaxID: maxID})
	return err
}

func readChannelHistory(ctx context.Context, api *tg.Client, peer peerRecord, maxID int) error {
	_, channelID, err := parseChatID(peer.ChatID)
	if err != nil {
		return err
	}
	channel := &tg.InputChannel{ChannelID: channelID, AccessHash: peer.AccessHash}
	_, err = api.ChannelsReadHistory(ctx, &tg.ChannelsReadHistoryRequest{Channel: channel, MaxID: maxID})
	return err
}

func (c *gotdClient) findPeer(ctx context.Context, chatID string) (peerRecord, error) {
	peer, err := c.peers.Find(ctx, chatID)
	if errors.Is(err, ErrUnknownChat) {
		return peer, fmt.Errorf("%w: %w", protocol.NewError(protocol.CodeNotFound, "Conversa não encontrada. Atualize a lista."), err)
	}
	return peer, err
}

func parseMessageID(id string) int {
	parsed, err := strconv.Atoi(id)
	if err != nil {
		return 0
	}
	return parsed
}

func entitiesOf(result any) tg.Entities {
	withEntities, ok := result.(tg.EntitiesResult)
	if !ok {
		return tg.Entities{}
	}
	return tg.EntitiesFromResult(withEntities)
}

func (c *gotdClient) savePeers(ctx context.Context, entities tg.Entities) {
	c.rememberNames(entities)
	for _, peer := range peerRecordsOf(entities) {
		if err := c.peers.Save(ctx, peer); err != nil {
			log.Printf("[STORE] erro ao salvar contato %s do Telegram: %v", peer.ChatID, err)
		}
	}
}

func (c *gotdClient) handleNewMessage(ctx context.Context, e tg.Entities, update *tg.UpdateNewMessage) error {
	c.receive(ctx, e, update.Message)
	return nil
}

func (c *gotdClient) handleNewChannelMessage(ctx context.Context, e tg.Entities, update *tg.UpdateNewChannelMessage) error {
	c.receive(ctx, e, update.Message)
	return nil
}

func (c *gotdClient) receive(ctx context.Context, e tg.Entities, messageClass tg.MessageClass) {
	c.savePeers(ctx, e)
	msg, ok := translateMessageClass(messageClass, e, c.currentSelf())
	if !ok {
		return
	}
	c.currentListener().OnMessage(chatInfoOf(msg.ChatID, e), msg)
}

func (c *gotdClient) Close() error {
	c.stop()
	if err := c.db.Close(); err != nil {
		return fmt.Errorf("erro ao fechar banco do Telegram: %w", err)
	}
	return nil
}

// noopListener avoids nil checks before the provider registers itself.
type noopListener struct{}

func (noopListener) OnMessage(history.ChatInfo, domain.Message)          {}
func (noopListener) OnStopped(error)                                     {}
func (noopListener) OnMessageChanged(string, string, chat.MessageChange) {}
func (noopListener) OnOutboxRead(string, int)                            {}
func (noopListener) OnTyping(domain.Typing)                              {}
func (noopListener) OnPresence(domain.Presence)                          {}
func (noopListener) OnChatMuted(string, int64)                           {}
func (noopListener) OnChatArchived(string, bool)                         {}
func (noopListener) OnStickersChanged()                                  {}
