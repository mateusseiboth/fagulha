/**
 * Reações (XEP-0444) e mensagens apagadas (XEP-0424), guardadas à parte das mensagens: chegam em
 * qualquer ordem (o histórico é lido de trás para frente) e a mensagem pode nem estar carregada.
 * A tela consulta por id na hora de desenhar. Puro.
 */
import type {
  Actor,
  ChatMessage,
  ReactionEvent,
  RetractionEvent,
} from "@core/xmpp/stanzas/message";

interface ActorReaction {
  emojis: string[];
  at: number;
}

/** conversa → id da mensagem → quem reagiu → emojis. */
export type ReactionsState = Record<string, Record<string, Record<Actor, ActorReaction>>>;

/** conversa → id da mensagem → quem apagou. */
export type RetractionsState = Record<string, Record<string, { actor: Actor; at: number }>>;

export interface ReactionSummary {
  emoji: string;
  count: number;
  mine: boolean;
  actors: Actor[];
}

export const ME: Actor = "me";

/** Os atalhos de reação, iguais no chat da empresa, no WhatsApp e no Telegram. */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

/** O mesmo critério da leitura da stanza (`actorFrom`), a partir da mensagem já montada. */
export const actorOf = (message: Pick<ChatMessage, "direction" | "type" | "from">): Actor => {
  if (message.direction === "out") return ME;
  return message.type === "groupchat" ? message.from : "peer";
};

/** Na sala vale o id que a sala carimbou; na conversa direta, o id da stanza. */
export const referenceIdOf = (message: ChatMessage) =>
  message.type === "groupchat" ? (message.serverId ?? message.id) : message.id;

const idsOf = (message: ChatMessage) =>
  [message.id, message.serverId].filter((id): id is string => !!id);

export const applyReaction = (state: ReactionsState, event: ReactionEvent): ReactionsState => {
  const conversation = state[event.conversationId] ?? {};
  const target = conversation[event.targetId] ?? {};
  // Histórico de trás para frente: a lista mais antiga não desfaz a mais nova.
  if ((target[event.actor]?.at ?? -1) > event.timestamp) return state;
  return {
    ...state,
    [event.conversationId]: {
      ...conversation,
      [event.targetId]: { ...target, [event.actor]: { emojis: event.emojis, at: event.timestamp } },
    },
  };
};

export const applyRetraction = (
  state: RetractionsState,
  event: RetractionEvent,
): RetractionsState => ({
  ...state,
  [event.conversationId]: {
    ...state[event.conversationId],
    [event.targetId]: { actor: event.actor, at: event.timestamp },
  },
});

/** A mesma mensagem pode ter sido citada pelo id da stanza ou pelo do servidor. */
const reactionsByActor = (
  state: ReactionsState,
  message: ChatMessage,
): Record<Actor, ActorReaction> =>
  Object.assign({}, ...idsOf(message).map((id) => state[message.conversationId]?.[id] ?? {}));

export const summarizeReactions = (
  state: ReactionsState,
  message: ChatMessage,
): ReactionSummary[] => {
  const byEmoji = new Map<string, Actor[]>();
  Object.entries(reactionsByActor(state, message)).forEach(([actor, reaction]) =>
    reaction.emojis.forEach((emoji) => byEmoji.set(emoji, [...(byEmoji.get(emoji) ?? []), actor])),
  );
  return [...byEmoji].map(([emoji, actors]) => ({
    emoji,
    count: actors.length,
    mine: actors.includes(ME),
    actors,
  }));
};

export const myEmojis = (state: ReactionsState, message: ChatMessage) =>
  reactionsByActor(state, message)[ME]?.emojis ?? [];

export const toggleEmoji = (current: readonly string[], emoji: string) =>
  current.includes(emoji) ? current.filter((e) => e !== emoji) : [...current, emoji];

/** Apagada de verdade só pelo próprio autor: pedido de outra pessoa é ignorado. */
export const isRetracted = (state: RetractionsState, message: ChatMessage) =>
  idsOf(message).some((id) => state[message.conversationId]?.[id]?.actor === actorOf(message));

/** Só a minha mensagem. Arquivo não passa pelo servidor: não há o que apagar lá. */
export const isRetractable = (message: ChatMessage) =>
  message.direction === "out" && message.content.kind !== "file";
