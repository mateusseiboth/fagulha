/**
 * Estado do chat XMPP. As regras estão em `@core/chat/*` (puras e testadas); a store só guarda e
 * chama. Cadeado por conversa e último cliente de cada contato são lembrados entre sessões.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { applyContactPresence, findClientsOf, type PresenceMap } from "@core/chat/contacts";
import {
  ensureConversation,
  insertMessages,
  compactForStorage,
  markConversationRead,
  trimConversation,
  type ConversationState,
} from "@core/chat/conversationReducer";
import type {
  ClientFamily,
  ConversationKind,
  LockSetting,
} from "@core/encryption/encryptionPolicy";
import type {
  AlertMessage,
  ChatMessage,
  ChatState,
  Marker,
  ReactionEvent,
  RetractionEvent,
} from "@core/xmpp/stanzas/message";
import {
  applyReaction,
  applyRetraction,
  type ReactionsState,
  type RetractionsState,
} from "@core/chat/messageReactions";
import { applyMarker, type MarkerState } from "@core/chat/messageStatus";
import { applyVote, type VoteEvent, type VotesState } from "@core/chat/poll";
import {
  archiveConversation,
  releaseArchived,
  unarchiveConversation,
  type ArchivedState,
} from "@core/chat/conversationArchive";
import type { RoomBookmark } from "@core/xmpp/stanzas/muc";
import type { ContactShow, IncomingPresence } from "@core/xmpp/stanzas/presence";
import { isWindowFocused } from "@lib/windowFocus";
import type { RosterContact } from "@core/xmpp/stanzas/roster";

export interface Occupant {
  nick: string;
  jid?: string;
  show: ContactShow;
}

interface ChatStore extends ConversationState {
  activeId?: string;
  roster: RosterContact[];
  presences: PresenceMap;
  lastKnownClients: Record<string, ClientFamily>;
  locks: Record<string, LockSetting>;
  bookmarks: RoomBookmark[];
  occupants: Record<string, Record<string, Occupant>>;
  chatStates: Record<string, ChatState>;
  alerts: AlertMessage[];
  replyTo?: ChatMessage;
  historyComplete: Record<string, boolean>;
  markers: MarkerState;
  reactions: ReactionsState;
  retractions: RetractionsState;
  /** Votos das enquetes, por conversa e enquete (como as reações). */
  votes: VotesState;
  /** Conversas fixadas no topo da lista. */
  pinned: Record<string, boolean>;
  /** Conversas arquivadas: fora da lista até chegar mensagem nova. */
  archived: ArchivedState;

  addMessages(messages: ChatMessage[], options?: { fromHistory?: boolean }): void;
  openConversation(id: string, kind: ConversationKind): void;
  closeConversation(): void;
  markRead(id: string): void;
  setRoster(roster: RosterContact[]): void;
  setBookmarks(bookmarks: RoomBookmark[]): void;
  applyPresence(presence: IncomingPresence): void;
  setChatState(from: string, state: ChatState): void;
  pushAlert(alert: AlertMessage): void;
  dismissAlert(alert: AlertMessage): void;
  setLock(conversationId: string, lock: LockSetting): void;
  setReplyTo(message: ChatMessage | undefined): void;
  setHistoryComplete(conversationId: string, complete: boolean): void;
  trimConversation(conversationId: string, keep: number): void;
  applyIncomingMarker(marker: {
    conversationId: string;
    mine: boolean;
    id: string;
    marker: Marker;
  }): void;
  applyReaction(reaction: ReactionEvent): void;
  applyRetraction(retraction: RetractionEvent): void;
  applyVote(vote: VoteEvent): void;
  togglePin(conversationId: string): void;
  /**
   * Arquiva: sai da lista, fica lida, perde o fixar e fecha se estiver aberta. Só mensagem nova
   * (mandada ou recebida) desarquiva; abrir a conversa não.
   */
  archive(conversationIds: readonly string[]): void;
  unarchive(conversationIds: readonly string[]): void;
  clientsOf(jid: string): ClientFamily[];
  lockOf(conversationId: string): LockSetting;
  reset(): void;
}

const EMPTY = {
  conversations: {},
  messages: {},
  activeId: undefined,
  roster: [],
  presences: {},
  bookmarks: [],
  occupants: {},
  chatStates: {},
  alerts: [],
  replyTo: undefined,
  historyComplete: {},
  markers: {},
  reactions: {},
  retractions: {},
  votes: {},
};

type PresenceApplier = (state: ChatStore, presence: IncomingPresence) => Partial<ChatStore>;

const PRESENCE_APPLIERS: Partial<Record<IncomingPresence["kind"], PresenceApplier>> = {
  presence: (state, p) => {
    const next = applyContactPresence(
      { presences: state.presences, lastKnown: state.lastKnownClients },
      p as Extract<IncomingPresence, { kind: "presence" }>,
    );
    return { presences: next.presences, lastKnownClients: next.lastKnown };
  },
  occupant: (state, p) => {
    const o = p as Extract<IncomingPresence, { kind: "occupant" }>;
    const { [o.nick]: _gone, ...others } = state.occupants[o.room] ?? {};
    const room =
      o.show === "offline"
        ? others
        : { ...others, [o.nick]: { nick: o.nick, ...(o.jid ? { jid: o.jid } : {}), show: o.show } };
    return { occupants: { ...state.occupants, [o.room]: room } };
  },
};

type MessagesListener = (messages: readonly ChatMessage[]) => void;
const messagesListeners = new Set<MessagesListener>();

/** Toda mensagem que entra na store (ao vivo e do histórico), já decifrada. Devolve o "desligar". */
export const onMessagesAdded = (listener: MessagesListener) => {
  messagesListeners.add(listener);
  return () => void messagesListeners.delete(listener);
};

export const useChatStore = create<ChatStore>()(
  persist(
    (set, get) => ({
      ...EMPTY,
      lastKnownClients: {},
      locks: {},
      pinned: {},
      archived: {},

      addMessages: (messages, options) => {
        set((s) => ({
          ...insertMessages(s, messages, {
            activeId: isWindowFocused() ? s.activeId : undefined,
            ...(options?.fromHistory ? { fromHistory: true } : {}),
          }),
          archived: releaseArchived(s.archived, messages),
        }));
        messagesListeners.forEach((listener) => listener(messages));
      },
      openConversation: (id, kind) =>
        set((s) => ({
          ...markConversationRead(ensureConversation(s, id, kind), id),
          activeId: id,
          replyTo: undefined,
        })),
      closeConversation: () => set({ activeId: undefined, replyTo: undefined }),
      markRead: (id) => set((s) => (s.conversations[id]?.unread ? markConversationRead(s, id) : s)),
      setRoster: (roster) => set({ roster }),
      setBookmarks: (bookmarks) => set({ bookmarks }),
      applyPresence: (presence) =>
        set((s) => PRESENCE_APPLIERS[presence.kind]?.(s, presence) ?? {}),
      setChatState: (from, state) =>
        set((s) => ({ chatStates: { ...s.chatStates, [from]: state } })),
      pushAlert: (alert) => set((s) => ({ alerts: [...s.alerts, alert] })),
      dismissAlert: (alert) => set((s) => ({ alerts: s.alerts.filter((a) => a !== alert) })),
      setLock: (conversationId, lock) =>
        set((s) => ({ locks: { ...s.locks, [conversationId]: lock } })),
      setReplyTo: (replyTo) => set({ replyTo }),
      setHistoryComplete: (conversationId, complete) =>
        set((s) => ({ historyComplete: { ...s.historyComplete, [conversationId]: complete } })),
      clientsOf: (jid) => findClientsOf(get().presences, jid, get().lastKnownClients),
      trimConversation: (conversationId, keep) =>
        set((s) => trimConversation(s, conversationId, keep)),
      // Marcador MEU (li em outro aparelho) zera as não lidas; o do contato atualiza ✓/✓✓.
      applyIncomingMarker: (marker) =>
        set((s) =>
          marker.mine
            ? markConversationRead(s, marker.conversationId)
            : { markers: applyMarker(s.markers, marker, s.messages[marker.conversationId]) },
        ),
      applyReaction: (reaction) =>
        set((s) => ({ reactions: applyReaction(s.reactions, reaction) })),
      applyRetraction: (retraction) =>
        set((s) => ({ retractions: applyRetraction(s.retractions, retraction) })),
      applyVote: (vote) => set((s) => ({ votes: applyVote(s.votes, vote) })),
      togglePin: (conversationId) =>
        set((s) => {
          const { [conversationId]: wasPinned, ...others } = s.pinned;
          return { pinned: wasPinned ? others : { ...others, [conversationId]: true } };
        }),
      archive: (conversationIds) =>
        set((s) => {
          const ids = new Set(conversationIds);
          const read = conversationIds.reduce<ConversationState>(markConversationRead, s);
          const closing = !!s.activeId && ids.has(s.activeId);
          return {
            conversations: read.conversations,
            pinned: Object.fromEntries(Object.entries(s.pinned).filter(([id]) => !ids.has(id))),
            archived: conversationIds.reduce(
              (acc, id) =>
                archiveConversation(
                  acc,
                  id,
                  Math.max(Date.now(), s.conversations[id]?.lastTimestamp ?? 0),
                ),
              s.archived,
            ),
            ...(closing ? { activeId: undefined, replyTo: undefined } : {}),
          };
        }),
      unarchive: (conversationIds) =>
        set((s) => ({ archived: conversationIds.reduce(unarchiveConversation, s.archived) })),
      lockOf: (conversationId) => get().locks[conversationId] ?? "auto",
      reset: () => set(EMPTY),
    }),
    {
      name: "fagulha.chat",
      // A lista lateral fica guardada para abrir já preenchida (compactada: figurinha pesa demais).
      partialize: (s) => ({
        locks: s.locks,
        lastKnownClients: s.lastKnownClients,
        conversations: compactForStorage(s.conversations),
        markers: s.markers,
        // O servidor pode não guardar reação no histórico: o que já se viu fica neste computador.
        reactions: s.reactions,
        retractions: s.retractions,
        // Voto vem sem corpo e o servidor pode não guardar: o que já se viu fica aqui.
        votes: s.votes,
        pinned: s.pinned,
        archived: s.archived,
      }),
    },
  ),
);
