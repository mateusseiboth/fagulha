/** Contatos: presença resumida, clientes usados (decide o cadeado) e ordem na lista. */
import { detectClientFamily, type ClientFamily } from "@core/encryption/encryptionPolicy";
import type { ContactShow } from "@core/xmpp/stanzas/presence";
import type { RosterContact } from "@core/xmpp/stanzas/roster";

export interface ResourcePresence {
  show: ContactShow;
  status?: string;
  capsNode?: string;
  versionName?: string;
  idleSince?: string;
}

/** jid sem recurso → recurso → presença. */
export type PresenceMap = Record<string, Record<string, ResourcePresence>>;

const SHOW_RANK: Record<ContactShow, number> = {
  chat: 0,
  online: 1,
  dnd: 2,
  away: 3,
  xa: 4,
  offline: 5,
};

/** Faixa na lista: disponível (inclui ocupado), ausente, offline. */
const SHOW_BAND: Record<ContactShow, number> = {
  chat: 0,
  online: 0,
  dnd: 0,
  away: 1,
  xa: 1,
  offline: 2,
};

const onlineResources = (presences: PresenceMap, jid: string) =>
  Object.values(presences[jid] ?? {}).filter((p) => p.show !== "offline");

export const summarizePresence = (presences: PresenceMap, jid: string): ContactShow =>
  onlineResources(presences, jid)
    .map((p) => p.show)
    .reduce<ContactShow>(
      (best, show) => (SHOW_RANK[show] < SHOW_RANK[best] ? show : best),
      "offline",
    );

export const findClientsOf = (
  presences: PresenceMap,
  jid: string,
  lastKnown: Record<string, ClientFamily>,
): ClientFamily[] => {
  const families = onlineResources(presences, jid).map((p) => detectClientFamily(p));
  if (families.length > 0) return families;
  const remembered = lastKnown[jid];
  return remembered ? [remembered] : [];
};

const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });

export const rankContacts = (contacts: readonly RosterContact[], presences: PresenceMap) =>
  contacts.toSorted(
    (a, b) =>
      SHOW_BAND[summarizePresence(presences, a.jid)] -
        SHOW_BAND[summarizePresence(presences, b.jid)] || collator.compare(a.name, b.name),
  );

export interface ContactPresenceState {
  presences: PresenceMap;
  /** Último cliente visto de cada contato. É o que decide o cadeado quando ele está offline. */
  lastKnown: Record<string, ClientFamily>;
}

const rememberClient = (
  lastKnown: Record<string, ClientFamily>,
  jid: string,
  presence: ResourcePresence,
) => {
  const family = detectClientFamily(presence);
  if (family === "other") return lastKnown;
  return { ...lastKnown, [jid]: family };
};

export const applyContactPresence = (
  state: ContactPresenceState,
  presence: { kind: "presence"; jid: string; resource: string } & ResourcePresence,
): ContactPresenceState => {
  const { jid, resource, kind: _kind, ...data } = presence;
  const { [resource]: _removed, ...others } = state.presences[jid] ?? {};
  if (data.show === "offline")
    return { ...state, presences: { ...state.presences, [jid]: others } };
  return {
    presences: { ...state.presences, [jid]: { ...others, [resource]: data } },
    lastKnown: rememberClient(state.lastKnown, jid, data),
  };
};

export const NO_GROUP = "Sem grupo";

/** Grupos do roster com seus contatos. Quem está em dois grupos aparece nos dois, como no Spark. */
export const groupContacts = <T extends { groups: string[] }>(contacts: readonly T[]) => {
  const byGroup = new Map<string, T[]>();
  contacts.forEach((c) =>
    (c.groups.length > 0 ? c.groups : [NO_GROUP]).forEach((g) =>
      byGroup.set(g, [...(byGroup.get(g) ?? []), c]),
    ),
  );
  return [...byGroup.entries()].toSorted(([a], [b]) => a.localeCompare(b, "pt-BR"));
};
