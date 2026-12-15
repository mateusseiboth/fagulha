/**
 * Índice da busca em todas as conversas: o que entra (texto já decifrado), como a edição se junta à
 * original e como um termo vira consulta. Puro; quem guarda é o IndexedDB (`@lib/searchDb`).
 */
import { lightContent } from "@core/chat/conversationReducer";
import { normalizeSearch, searchableTextOf } from "@core/chat/search";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

export interface IndexedMessage {
  /** `conversa|id da original`: a edição cai na mesma chave e troca o texto. */
  key: string;
  conversationId: string;
  timestamp: number;
  /** Palavras sem acento e em minúsculas: o índice do IndexedDB procura pelo começo delas. */
  words: string[];
  /** Já tem o texto de uma edição: a original que chegar depois (histórico de trás para frente) não desfaz. */
  corrected: boolean;
  /** Horário da versão cujo texto está guardado: edição mais antiga não troca a mais nova. */
  textAt: number;
  message: ChatMessage;
}

export interface SearchPlan {
  /** O termo inteiro, como aparece no texto (sem acento e sem caixa). */
  needle: string;
  /** A palavra mais longa do termo: é ela que vai ao índice, a mais seletiva. */
  probe: string;
}

export interface Snippet {
  before: string;
  match: string;
  after: string;
}

const MIN_TERM = 2;
const SNIPPET_RADIUS = 60;
const WORD_SEPARATOR = /[^\p{L}\p{N}]+/u;

export const wordsOf = (text: string) => [
  ...new Set(normalizeSearch(text).split(WORD_SEPARATOR).filter(Boolean)),
];

export const indexedTextOf = (entry: IndexedMessage) => searchableTextOf(entry.message.content);

export const toIndexed = (message: ChatMessage): IndexedMessage | undefined => {
  const text = searchableTextOf(message.content).trim();
  if (!text) return undefined;
  const id = message.replaces ?? message.id;
  return {
    key: `${message.conversationId}|${id}`,
    conversationId: message.conversationId,
    timestamp: message.timestamp,
    words: wordsOf(text),
    corrected: !!message.replaces || !!message.editedAt,
    textAt: message.editedAt ?? message.timestamp,
    message: { ...lightContent(message), id },
  };
};

/** A original fica com o lugar (id, horário, autor); o texto é o da edição mais recente que se viu. */
const withTextOf = (base: IndexedMessage, edited: IndexedMessage): IndexedMessage => ({
  ...base,
  words: edited.words,
  corrected: true,
  textAt: edited.textAt,
  message: { ...base.message, content: edited.message.content },
});

export const mergeIndexed = (existing: IndexedMessage | undefined, incoming: IndexedMessage) => {
  if (!existing) return incoming;
  if (incoming.message.replaces && existing.corrected && existing.textAt > incoming.textAt)
    return existing;
  if (incoming.message.replaces) return withTextOf(existing, incoming);
  if (existing.corrected && !incoming.corrected) return withTextOf(incoming, existing);
  return incoming;
};

export const planSearch = (term: string): SearchPlan | undefined => {
  const needle = normalizeSearch(term.trim());
  const probe = wordsOf(term).toSorted((a, b) => b.length - a.length)[0];
  if (needle.length < MIN_TERM || !probe) return undefined;
  return { needle, probe };
};

export const matchesPlan = (entry: IndexedMessage, plan: SearchPlan) =>
  normalizeSearch(indexedTextOf(entry)).includes(plan.needle);

/**
 * Trecho em volta do termo, para destacar. Tirar acento não muda o tamanho do texto em português
 * (cada letra acentuada vira uma letra), então a posição no texto normalizado vale no original.
 */
export const snippetOf = (text: string, needle: string): Snippet => {
  const flat = text.replace(/\s+/g, " ");
  const at = normalizeSearch(flat).indexOf(needle);
  if (at < 0) return { before: flat.slice(0, SNIPPET_RADIUS * 2), match: "", after: "" };
  const start = Math.max(0, at - SNIPPET_RADIUS);
  const end = at + needle.length;
  return {
    before: (start > 0 ? "…" : "") + flat.slice(start, at),
    match: flat.slice(at, end),
    after: flat.slice(end, end + SNIPPET_RADIUS * 2),
  };
};
