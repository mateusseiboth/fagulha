/**
 * Enquete (protocolo nosso, `urn:fagulha:poll:0`). A enquete é uma mensagem com corpo LEGÍVEL (o
 * Spark e o Dino mostram a pergunta e as opções como texto) e o elemento `<poll>` com o JSON, que
 * passa pelo mesmo cifrador do corpo quando a conversa está com cadeado. O voto é uma stanza sem
 * corpo (`<vote>`, como a reação do XEP-0444): a lista inteira das opções de quem votou, a mais
 * nova vence. Os votos ficam num mapa à parte, por conversa e id da enquete. Puro.
 */
import { ME } from "@core/chat/messageReactions";
import type { Actor, ChatMessage } from "@core/xmpp/stanzas/message";

export interface PollOption {
  id: string;
  text: string;
}

export interface PollContent {
  kind: "poll";
  question: string;
  options: PollOption[];
  /** Cada pessoa pode marcar mais de uma opção. */
  multiple: boolean;
}

export interface VoteEvent {
  conversationId: string;
  /** Id de referência da enquete (`referenceIdOf`: o da sala na sala, o da stanza na direta). */
  targetId: string;
  actor: Actor;
  options: string[];
  timestamp: number;
}

interface ActorVote {
  options: string[];
  at: number;
}

/** conversa → id da enquete → quem votou → opções. */
export type VotesState = Record<string, Record<string, Record<Actor, ActorVote>>>;

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 12;

/** Monta a enquete do formulário: tira opção vazia e repetida, numera as que ficam. */
export const createPoll = (
  question: string,
  options: readonly string[],
  multiple: boolean,
): PollContent => ({
  kind: "poll",
  question: question.trim(),
  options: [...new Set(options.map((o) => o.trim()).filter(Boolean))].map((text, i) => ({
    id: String(i + 1),
    text,
  })),
  multiple,
});

export const isValidPoll = (poll: PollContent) =>
  !!poll.question &&
  poll.options.length >= POLL_MIN_OPTIONS &&
  poll.options.length <= POLL_MAX_OPTIONS;

/** O que o Spark e o Dino mostram: a pergunta e as opções numeradas. */
export const buildPollFallback = (poll: PollContent) =>
  [
    `📊 Enquete: ${poll.question}`,
    ...poll.options.map((o) => `${o.id}. ${o.text}`),
    "Vote pelo Fagulha.",
  ].join("\n");

export const serializePoll = ({ question, options, multiple }: PollContent) =>
  JSON.stringify({ question, options, multiple });

const isOption = (value: unknown): value is PollOption =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as PollOption).id === "string" &&
  typeof (value as PollOption).text === "string";

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const createPollFromParts = (
  question: string,
  options: PollOption[],
  multiple: boolean,
): PollContent => ({
  kind: "poll",
  question,
  options: options.slice(0, POLL_MAX_OPTIONS),
  multiple,
});

/** JSON de outra pessoa: só vira enquete com o formato certo, senão a mensagem fica como texto. */
export const parsePoll = (text: string): PollContent | undefined => {
  const data = parseJson(text) as Partial<PollContent> | undefined;
  if (typeof data?.question !== "string" || !Array.isArray(data.options)) return undefined;
  if (!data.options.every(isOption)) return undefined;
  const poll = createPollFromParts(data.question, data.options, data.multiple === true);
  return isValidPoll(poll) ? poll : undefined;
};

export const applyVote = (state: VotesState, event: VoteEvent): VotesState => {
  const conversation = state[event.conversationId] ?? {};
  const target = conversation[event.targetId] ?? {};
  // Histórico de trás para frente: o voto mais antigo não desfaz o mais novo.
  if ((target[event.actor]?.at ?? -1) > event.timestamp) return state;
  return {
    ...state,
    [event.conversationId]: {
      ...conversation,
      [event.targetId]: {
        ...target,
        [event.actor]: { options: event.options, at: event.timestamp },
      },
    },
  };
};

export interface PollTally {
  option: PollOption;
  actors: Actor[];
  mine: boolean;
}

/** A enquete pode ter sido citada pelo id da stanza ou pelo do servidor. */
const votesOf = (state: VotesState, message: ChatMessage): Record<Actor, ActorVote> =>
  Object.assign(
    {},
    ...[message.id, message.serverId]
      .filter((id): id is string => !!id)
      .map((id) => state[message.conversationId]?.[id] ?? {}),
  );

export const tallyPoll = (
  state: VotesState,
  message: ChatMessage,
  poll: PollContent,
): { tallies: PollTally[]; voters: number } => {
  const votes = Object.entries(votesOf(state, message)).filter(([, v]) => v.options.length > 0);
  const tallies = poll.options.map((option) => {
    const actors = votes.filter(([, v]) => v.options.includes(option.id)).map(([actor]) => actor);
    return { option, actors, mine: actors.includes(ME) };
  });
  return { tallies, voters: votes.length };
};

/** Clique numa opção: escolha única troca; várias liga e desliga. */
export const toggleVote = (current: readonly string[], optionId: string, multiple: boolean) => {
  const has = current.includes(optionId);
  if (!multiple) return has ? [] : [optionId];
  return has ? current.filter((id) => id !== optionId) : [...current, optionId];
};

export const myVote = (state: VotesState, message: ChatMessage) =>
  votesOf(state, message)[ME]?.options ?? [];
