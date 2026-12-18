/** Busca na conversa: no texto JÁ DECIFRADO (o servidor só enxerga o cifrado), sem acento e sem caixa. */
import type { ChatContent } from "@core/chat/chatContent";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

export const normalizeSearch = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");

const SEARCHABLE_TEXT: {
  [K in ChatContent["kind"]]: (c: Extract<ChatContent, { kind: K }>) => string;
} = {
  text: (c) => c.text,
  file: (c) => c.name,
  sticker: () => "",
  event: () => "",
  poll: (c) => [c.question, ...c.options.map((o) => o.text)].join(" "),
};

export const searchableTextOf = (content: ChatContent) =>
  (SEARCHABLE_TEXT[content.kind] as (c: ChatContent) => string)(content);

/** Ids das mensagens que contêm o termo, na ordem da conversa. */
export const searchMessages = (messages: readonly ChatMessage[], term: string) => {
  const needle = normalizeSearch(term.trim());
  if (!needle) return [];
  return messages
    .filter((m) => normalizeSearch(searchableTextOf(m.content)).includes(needle))
    .map((m) => m.id);
};
