/** Links nas mensagens: a mesma regra serve para deixar clicável e para a aba Links da galeria. */
import type { ChatMessage } from "@core/xmpp/stanzas/message";

/** Com grupo de captura: o `split` do texto rico depende disso para alternar texto e link. */
export const URL_PATTERN = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

export interface LinkItem {
  url: string;
  messageId: string;
  timestamp: number;
}

const linksOf = (message: ChatMessage): LinkItem[] =>
  message.content.kind === "text"
    ? [...message.content.text.matchAll(URL_PATTERN)].map((m) => ({
        url: m[0],
        messageId: message.id,
        timestamp: message.timestamp,
      }))
    : [];

/** Mais recentes primeiro; o mesmo link mandado de novo aparece uma vez, na vez mais recente. */
export const collectLinks = (messages: readonly ChatMessage[]) => {
  const newestFirst = messages.flatMap(linksOf).toSorted((a, b) => b.timestamp - a.timestamp);
  return [...new Map(newestFirst.toReversed().map((l) => [l.url, l])).values()].toSorted(
    (a, b) => b.timestamp - a.timestamp,
  );
};
