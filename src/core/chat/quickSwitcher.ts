/**
 * Ctrl+J: acha contato, sala ou conversa pelo nome (sem acento, sem maiúscula) para ir direto.
 * Puro: a tela só monta as entradas e mostra o resultado.
 */
import type { Conversation } from "@core/chat/conversationReducer";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { localOf } from "@core/xmpp/jid";
import type { RoomBookmark } from "@core/xmpp/stanzas/muc";
import type { RosterContact } from "@core/xmpp/stanzas/roster";

export interface SwitcherEntry {
  id: string;
  kind: ConversationKind;
  name: string;
  lastTimestamp: number;
}

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();

/** Contatos e salas favoritas, mais as conversas com quem não está em nenhum dos dois. */
export const buildSwitcherEntries = ({
  roster,
  bookmarks,
  conversations,
}: {
  roster: readonly RosterContact[];
  bookmarks: readonly RoomBookmark[];
  conversations: Record<string, Conversation>;
}): SwitcherEntry[] => {
  const lastOf = (id: string) => conversations[id]?.lastTimestamp ?? 0;
  const known: SwitcherEntry[] = [
    ...roster.map((c) => ({
      id: c.jid,
      kind: "direct" as const,
      name: c.name,
      lastTimestamp: lastOf(c.jid),
    })),
    ...bookmarks.map((b) => ({
      id: b.room,
      kind: "group" as const,
      name: b.name ?? localOf(b.room),
      lastTimestamp: lastOf(b.room),
    })),
  ];
  const ids = new Set(known.map((e) => e.id));
  const others = Object.values(conversations)
    .filter((c) => !ids.has(c.id))
    .map((c) => ({ id: c.id, kind: c.kind, name: localOf(c.id), lastTimestamp: c.lastTimestamp }));
  return [...known, ...others];
};

/** Menor é melhor: começo do nome, começo de uma palavra, meio do nome, usuário do JID. */
const RANKERS: ReadonlyArray<(name: string, user: string, term: string) => boolean> = [
  (name, _user, term) => name.startsWith(term),
  (name, _user, term) => name.split(/\s+/).some((word) => word.startsWith(term)),
  (name, _user, term) => name.includes(term),
  (_name, user, term) => user.includes(term),
];

const rankOf = (entry: SwitcherEntry, term: string) =>
  RANKERS.findIndex((matches) =>
    matches(normalize(entry.name), normalize(localOf(entry.id)), term),
  );

const byRecent = (a: SwitcherEntry, b: SwitcherEntry) =>
  b.lastTimestamp - a.lastTimestamp || a.name.localeCompare(b.name, "pt-BR");

export const findSwitcherEntries = (
  entries: readonly SwitcherEntry[],
  query: string,
  limit = 8,
): SwitcherEntry[] => {
  const term = normalize(query);
  if (!term)
    return entries
      .filter((e) => e.lastTimestamp > 0)
      .toSorted(byRecent)
      .slice(0, limit);
  return entries
    .map((entry) => ({ entry, rank: rankOf(entry, term) }))
    .filter((r) => r.rank >= 0)
    .toSorted((a, b) => a.rank - b.rank || byRecent(a.entry, b.entry))
    .slice(0, limit)
    .map((r) => r.entry);
};
