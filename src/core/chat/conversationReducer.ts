/**
 * Estado das conversas, em funções puras. A store (zustand) só chama estas funções.
 *
 * A mesma mensagem chega por mais de um caminho (eco da sala, carbon, MAM), então a inserção
 * deduplica pelo id e completa o id do servidor quando ele aparece depois.
 */
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { applyCorrection, isCorrectionOf, isStaleCorrection } from "@core/chat/messageEdit";

export interface Conversation {
  id: string;
  kind: ConversationKind;
  unread: number;
  lastTimestamp: number;
  lastMessage?: ChatMessage;
  /**
   * Tudo até aqui está lido: abri a conversa ou respondi (por aqui, pelo Dino ou pelo celular).
   * Recebida mais antiga (offline entregue depois do histórico) não volta a contar.
   */
  readUpTo?: number;
}

export interface ConversationState {
  conversations: Record<string, Conversation>;
  messages: Record<string, ChatMessage[]>;
}

export interface InsertOptions {
  /** Conversa aberta na tela: o que chega nela já está lido. */
  activeId: string | undefined;
  /** Página de histórico: nunca conta como não lida. */
  fromHistory?: boolean;
}

const kindOf = (message: ChatMessage): ConversationKind =>
  message.type === "groupchat" ? "group" : "direct";

const isSameMessage = (a: ChatMessage, b: ChatMessage) =>
  a.id === b.id || (!!a.serverId && a.serverId === b.serverId);

const mergeMessage = (list: ChatMessage[], incoming: ChatMessage) => {
  const index = list.findIndex((m) => isSameMessage(m, incoming));
  if (index < 0) return { list: [...list, incoming], added: true };
  const merged = { ...list[index]!, ...(incoming.serverId ? { serverId: incoming.serverId } : {}) };
  return { list: list.with(index, merged), added: false };
};

const countsAsUnread = (message: ChatMessage, options: InsertOptions) =>
  !options.fromHistory && message.direction === "in" && message.conversationId !== options.activeId;

const emptyConversation = (message: ChatMessage): Conversation => ({
  id: message.conversationId,
  kind: kindOf(message),
  unread: 0,
  lastTimestamp: 0,
});

/** Mensagem minha: se é a mais nova, eu li tudo antes dela (respondi). */
const UNREAD_BY_DIRECTION: Record<
  ChatMessage["direction"],
  (
    base: Conversation,
    message: ChatMessage,
    counts: boolean,
    isNewest: boolean,
  ) => Partial<Conversation>
> = {
  out: (base, message, _counts, isNewest) => ({
    unread: isNewest ? 0 : base.unread,
    readUpTo: Math.max(base.readUpTo ?? 0, message.timestamp),
  }),
  in: (base, message, counts) => ({
    unread: base.unread + (counts && message.timestamp > (base.readUpTo ?? 0) ? 1 : 0),
  }),
};

const updateConversation = (
  current: Conversation | undefined,
  message: ChatMessage,
  counts: boolean,
): Conversation => {
  const base = current ?? emptyConversation(message);
  const isNewest = message.timestamp >= base.lastTimestamp;
  return {
    ...base,
    ...UNREAD_BY_DIRECTION[message.direction](base, message, counts, isNewest),
    ...(isNewest ? { lastTimestamp: message.timestamp, lastMessage: message } : {}),
  };
};

const byTimestamp = (a: ChatMessage, b: ChatMessage) => a.timestamp - b.timestamp;

/** Prévia da lista lateral com o texto corrigido, sem mudar o lugar da conversa. */
const withCorrectedPreview = (
  conversation: Conversation | undefined,
  correction: ChatMessage,
): Conversation | undefined => {
  const last = conversation?.lastMessage;
  if (!conversation || !last || !isCorrectionOf(correction, last)) return undefined;
  return { ...conversation, lastMessage: applyCorrection(last, correction) };
};

const correctTarget = (
  state: ConversationState,
  target: ChatMessage,
  correction: ChatMessage,
): ConversationState => {
  const id = correction.conversationId;
  const conversation = withCorrectedPreview(state.conversations[id], correction);
  return {
    conversations: conversation
      ? { ...state.conversations, [id]: conversation }
      : state.conversations,
    messages: {
      ...state.messages,
      [id]: (state.messages[id] ?? []).map((m) =>
        m === target ? applyCorrection(target, correction) : m,
      ),
    },
  };
};

/**
 * Correção de mensagem que ainda não foi carregada: fica na lista como mensagem própria até a
 * original chegar pelo histórico (`absorbCorrections`). Nunca conta como não lida.
 */
const holdCorrection = (
  state: ConversationState,
  correction: ChatMessage,
  options: InsertOptions,
): ConversationState => {
  const id = correction.conversationId;
  const current = state.conversations[id];
  // Ao vivo, corrigir algo antigo não passa a conversa para o topo.
  const keepPlace = options.fromHistory ? undefined : current;
  return {
    conversations: {
      ...state.conversations,
      [id]:
        withCorrectedPreview(current, correction) ??
        keepPlace ??
        updateConversation(current, correction, false),
    },
    messages: {
      ...state.messages,
      [id]: [...(state.messages[id] ?? []), correction].toSorted(byTimestamp),
    },
  };
};

const insertCorrection = (
  state: ConversationState,
  correction: ChatMessage,
  options: InsertOptions,
): ConversationState => {
  const list = state.messages[correction.conversationId] ?? [];
  const target = list.find((m) => isCorrectionOf(correction, m));
  if (!target) return holdCorrection(state, correction, options);
  if (options.fromHistory && isStaleCorrection(target, correction)) return state;
  return correctTarget(state, target, correction);
};

/** A original chegou: recebe as correções que estavam esperando por ela, que saem da lista. */
const absorbCorrections = (state: ConversationState, original: ChatMessage): ConversationState => {
  const id = original.conversationId;
  const list = state.messages[id] ?? [];
  const waiting = list.filter((m) => m !== original && isCorrectionOf(m, original));
  if (waiting.length === 0) return state;
  const corrected = waiting.reduce(applyCorrection, original);
  const messages = list
    .filter((m) => !waiting.includes(m))
    .map((m) => (m === original ? corrected : m));
  const conversation = state.conversations[id]!;
  const newest = messages.at(-1)!;
  const wasPreview = [original.id, ...waiting.map((m) => m.id)].includes(
    conversation.lastMessage?.id ?? "",
  );
  return {
    conversations: wasPreview
      ? {
          ...state.conversations,
          [id]: { ...conversation, lastMessage: newest, lastTimestamp: newest.timestamp },
        }
      : state.conversations,
    messages: { ...state.messages, [id]: messages },
  };
};

const insertOne = (
  state: ConversationState,
  message: ChatMessage,
  options: InsertOptions,
): ConversationState => {
  if (message.replaces) return insertCorrection(state, message, options);
  const id = message.conversationId;
  const { list, added } = mergeMessage(state.messages[id] ?? [], message);
  const counts = added && countsAsUnread(message, options);
  const stored = list.find((m) => isSameMessage(m, message)) ?? message;
  return absorbCorrections(
    {
      conversations: {
        ...state.conversations,
        [id]: updateConversation(state.conversations[id], stored, counts),
      },
      messages: { ...state.messages, [id]: list.toSorted(byTimestamp) },
    },
    stored,
  );
};

export const insertMessages = (
  state: ConversationState,
  messages: readonly ChatMessage[],
  options: InsertOptions,
) => messages.reduce((acc, m) => insertOne(acc, m, options), state);

export const markConversationRead = (state: ConversationState, id: string): ConversationState => {
  const conversation = state.conversations[id];
  if (!conversation) return state;
  return {
    ...state,
    conversations: {
      ...state.conversations,
      [id]: {
        ...conversation,
        unread: 0,
        readUpTo: Math.max(conversation.readUpTo ?? 0, conversation.lastTimestamp),
      },
    },
  };
};

export const ensureConversation = (
  state: ConversationState,
  id: string,
  kind: ConversationKind,
): ConversationState => {
  if (state.conversations[id]) return state;
  return {
    ...state,
    conversations: { ...state.conversations, [id]: { id, kind, unread: 0, lastTimestamp: 0 } },
  };
};

/** Fixadas em cima; dentro de cada grupo, a mais recente primeiro. */
export const sortConversations = (
  conversations: Record<string, Conversation>,
  pinned: Record<string, boolean> = {},
) =>
  Object.values(conversations).toSorted(
    (a, b) => Number(!!pinned[b.id]) - Number(!!pinned[a.id]) || b.lastTimestamp - a.lastTimestamp,
  );

/** Placeholder leve no lugar do conteúdo pesado: a prévia só precisa saber o tipo. */
const LIGHT_STICKER = { kind: "sticker", sticker: { source: "url", hash: "", url: "" } } as const;

export const lightContent = (message: ChatMessage): ChatMessage =>
  message.content.kind === "sticker" ? { ...message, content: LIGHT_STICKER } : message;

/**
 * Lista lateral para guardar no computador. Figurinha inline tem centenas de KB e o
 * localStorage tem 5 MB: guarda só o que a prévia mostra.
 */
export const compactForStorage = (conversations: Record<string, Conversation>) =>
  Object.fromEntries(
    Object.entries(conversations).map(([id, c]) => [
      id,
      c.lastMessage ? { ...c, lastMessage: lightContent(c.lastMessage) } : c,
    ]),
  );

/**
 * Conversa que saiu da tela fica só com as últimas mensagens: o histórico inteiro de cada
 * conversa aberta ficava na memória da tela (o WebKit chegava a 126 MB só de JavaScript).
 * Ao voltar, o histórico mais antigo é lido de novo do banco deste computador.
 */
export const trimConversation = (
  state: ConversationState,
  id: string,
  keep: number,
): ConversationState => {
  const list = state.messages[id];
  if (!list || list.length <= keep) return state;
  return { ...state, messages: { ...state.messages, [id]: list.slice(-keep) } };
};
