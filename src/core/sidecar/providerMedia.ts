/** WhatsApp/Telegram: tipo da mídia no envio, busca e links da conversa. */
import { URL_PATTERN, type LinkItem } from "@core/chat/links";
import { normalizeSearch } from "@core/chat/search";
import type { MediaKind, SidecarMessage } from "@core/sidecar/sidecarTypes";

const SEND_KIND_BY_PREFIX: ReadonlyArray<readonly [string, MediaKind]> = [
  ["image/", "image"],
  ["video/", "video"],
  ["audio/", "audio"],
];

/** Figurinha e voz são escolhas da tela; aqui é só o arquivo anexado. */
export const sendKindOf = (mime: string): MediaKind =>
  SEND_KIND_BY_PREFIX.find(([prefix]) => mime.startsWith(prefix))?.[1] ?? "document";

const searchableText = (m: SidecarMessage) =>
  [m.text, m.media?.caption, m.media?.fileName].filter(Boolean).join(" ");

export const searchProviderMessages = (messages: readonly SidecarMessage[], term: string) => {
  const needle = normalizeSearch(term.trim());
  if (!needle) return [];
  return messages
    .filter((m) => normalizeSearch(searchableText(m)).includes(needle))
    .map((m) => m.id);
};

export const collectProviderLinks = (messages: readonly SidecarMessage[]): LinkItem[] => {
  const all = messages.flatMap((m) =>
    [...`${m.text ?? ""} ${m.media?.caption ?? ""}`.matchAll(URL_PATTERN)].map((match) => ({
      url: match[0],
      messageId: m.id,
      timestamp: m.timestamp,
    })),
  );
  return [
    ...new Map(all.toSorted((a, b) => a.timestamp - b.timestamp).map((l) => [l.url, l])).values(),
  ].toSorted((a, b) => b.timestamp - a.timestamp);
};
