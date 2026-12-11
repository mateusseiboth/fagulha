/**
 * Estado das conversas, em funções puras. A store (zustand) só chama estas funções.
 *
 * A mesma mensagem chega por mais de um caminho (eco da sala, carbon, MAM), então a inserção
 * deduplica pelo id e completa o id do servidor quando ele aparece depois.
 */
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";

export interface Conversation {
  id: string;
  kind: ConversationKind;
  unread: number;
  lastTimestamp: number;
  lastMessage?: ChatMessage;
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

const updateConversation = (
  current: Conversation | undefined,
  message: ChatMessage,
  unreadDelta: number,
): Conversation => {
  const base: Conversation = current ?? {
    id: message.conversationId,
    kind: kindOf(message),
    unread: 0,
    lastTimestamp: 0,
  };
  const isNewest = message.timestamp >= base.lastTimestamp;
  return {
    ...base,
    unread: base.unread + unreadDelta,
    ...(isNewest ? { lastTimestamp: message.timestamp, lastMessage: message } : {}),
  };
};

const insertOne = (
  state: ConversationState,
  message: ChatMessage,
  options: InsertOptions,
): ConversationState => {
  const id = message.conversationId;
  const { list, added } = mergeMessage(state.messages[id] ?? [], message);
  const unreadDelta = added && countsAsUnread(message, options) ? 1 : 0;
  return {
    conversations: {
      ...state.conversations,
      [id]: updateConversation(state.conversations[id], message, unreadDelta),
    },
    messages: { ...state.messages, [id]: list.toSorted((a, b) => a.timestamp - b.timestamp) },
  };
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
    conversations: { ...state.conversations, [id]: { ...conversation, unread: 0 } },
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

export const sortConversations = (conversations: Record<string, Conversation>) =>
  Object.values(conversations).toSorted((a, b) => b.lastTimestamp - a.lastTimestamp);

/** Placeholder leve no lugar do conteúdo pesado: a prévia só precisa saber o tipo. */
const LIGHT_STICKER = { kind: "sticker", sticker: { source: "url", hash: "", url: "" } } as const;

const lightContent = (message: ChatMessage): ChatMessage =>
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
 * Ao voltar, o histórico mais antigo é buscado de novo no servidor.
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
