/** Stanzas de presença: a que o Fagulha publica e as que chegam (contatos e ocupantes de sala). */
import { xml, type Element } from "@xmpp/xml";
import { FAGULHA_CAPS_NODE } from "@core/encryption/encryptionPolicy";
import type { PresenceShow, ResolvedPresence } from "@core/presence/presencePolicy";
import { bareJid, resourceOf } from "@core/xmpp/jid";
import { NS } from "@core/xmpp/namespaces";

export type ContactShow = PresenceShow | "offline";

export type IncomingPresence =
  | {
      kind: "presence";
      jid: string;
      resource: string;
      show: ContactShow;
      status?: string;
      capsNode?: string;
      idleSince?: string;
      photoHash?: string;
    }
  | { kind: "occupant"; room: string; nick: string; jid?: string; show: ContactShow }
  | { kind: "subscribe" | "subscribed" | "unsubscribe" | "unsubscribed"; jid: string }
  | { kind: "error"; jid: string; condition: string }
  | { kind: "ignored" };

const PRIORITY = 0;
const SHOWS = new Set<string>(["chat", "away", "xa", "dnd"]);
const SUBSCRIPTION_TYPES = new Set(["subscribe", "subscribed", "unsubscribe", "unsubscribed"]);

/** `online` é a ausência de `<show>` no protocolo. */
const buildShow = (show: PresenceShow) => (show === "online" ? undefined : xml("show", {}, show));

export const buildPresence = (
  presence: ResolvedPresence,
  { capsVer, photoHash }: { capsVer: string; photoHash?: string },
) =>
  xml(
    "presence",
    {},
    buildShow(presence.show),
    presence.status ? xml("status", {}, presence.status) : undefined,
    xml("priority", {}, String(PRIORITY)),
    xml("c", { xmlns: NS.CAPS, hash: "sha-1", node: FAGULHA_CAPS_NODE, ver: capsVer }),
    presence.idleSince ? xml("idle", { xmlns: NS.IDLE, since: presence.idleSince }) : undefined,
    // XEP-0153: é por este hash que o Spark e o Dino sabem que a foto mudou.
    photoHash ? xml("x", { xmlns: NS.VCARD_UPDATE }, xml("photo", {}, photoHash)) : undefined,
  );

export const buildUnavailable = () => xml("presence", { type: "unavailable" });

export const buildSubscription = (to: string, type: "subscribe" | "subscribed" | "unsubscribed") =>
  xml("presence", { to, type });

const readShow = (el: Element): ContactShow => {
  if (el.attrs.type === "unavailable") return "offline";
  const show = el.getChildText("show") ?? "";
  return SHOWS.has(show) ? (show as PresenceShow) : "online";
};

const optional = <K extends string>(key: K, value: string | null | undefined) =>
  (value ? { [key]: value } : {}) as Partial<Record<K, string>>;

type PresenceReader = (el: Element) => IncomingPresence | undefined;

const readError: PresenceReader = (el) => {
  if (el.attrs.type !== "error") return undefined;
  const condition =
    el
      .getChild("error")
      ?.getChildElements()
      .find((c) => c.getNS() === NS.STANZAS)?.name ?? "undefined-condition";
  return { kind: "error", jid: bareJid(el.attrs.from ?? ""), condition };
};

const readSubscription: PresenceReader = (el) => {
  const type = el.attrs.type ?? "";
  if (!SUBSCRIPTION_TYPES.has(type)) return undefined;
  return { kind: type as "subscribe", jid: bareJid(el.attrs.from ?? "") };
};

const readOccupant: PresenceReader = (el) => {
  const muc = el.getChild("x", NS.MUC_USER);
  if (!muc) return undefined;
  const from = el.attrs.from ?? "";
  const realJid = muc.getChild("item")?.attrs.jid;
  return {
    kind: "occupant",
    room: bareJid(from),
    nick: resourceOf(from),
    ...optional("jid", realJid && bareJid(realJid)),
    show: readShow(el),
  };
};

const readContact: PresenceReader = (el) => {
  const from = el.attrs.from;
  if (!from) return undefined;
  return {
    kind: "presence",
    jid: bareJid(from),
    resource: resourceOf(from),
    show: readShow(el),
    ...optional("status", el.getChildText("status")),
    ...optional("capsNode", el.getChild("c", NS.CAPS)?.attrs.node),
    ...optional("idleSince", el.getChild("idle", NS.IDLE)?.attrs.since),
    ...optional("photoHash", el.getChild("x", NS.VCARD_UPDATE)?.getChildText("photo")),
  };
};

const PRESENCE_READERS: readonly PresenceReader[] = [
  readError,
  readSubscription,
  readOccupant,
  readContact,
];

export const parsePresence = (el: Element): IncomingPresence =>
  PRESENCE_READERS.reduce<IncomingPresence | undefined>(
    (found, read) => found ?? read(el),
    undefined,
  ) ?? { kind: "ignored" };
