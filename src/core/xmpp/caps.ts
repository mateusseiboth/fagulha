/** Entity caps (XEP-0115) e o disco#info que o Fagulha responde. */
import { NS } from "@core/xmpp/namespaces";

export interface DiscoIdentity {
  category: string;
  type: string;
  name?: string;
  lang?: string;
}

export interface DiscoInfo {
  identities: DiscoIdentity[];
  features: string[];
}

export const FAGULHA_DISCO: DiscoInfo = {
  identities: [{ category: "client", type: "pc", name: "Fagulha" }],
  features: [
    NS.CAPS,
    NS.DISCO_INFO,
    NS.DISCO_ITEMS,
    NS.MUC,
    NS.CHAT_STATES,
    NS.CHAT_MARKERS,
    NS.RECEIPTS,
    NS.REPLY,
    NS.FALLBACK,
    NS.CORRECTION,
    NS.REACTIONS,
    NS.RETRACT,
    NS.IDLE,
    NS.VERSION,
    "urn:xmpp:ping",
    // Transferência de arquivo do Dino custom e do Spark: sem anunciar, eles não oferecem.
    "http://jabber.org/protocol/si",
    "http://jabber.org/protocol/si/profile/file-transfer",
    "http://jabber.org/protocol/ibb",
    // SOCKS5 (XEP-0065): o Spark prefere, e é o caminho rápido com ele.
    "http://jabber.org/protocol/bytestreams",
    // Modo nativo Fagulha ↔ Fagulha (HTTP na rede local): só usado com quem anuncia também.
    "urn:fagulha:transfer:0",
  ],
};

const identityKey = (i: DiscoIdentity) => `${i.category}/${i.type}/${i.lang ?? ""}/${i.name ?? ""}`;

export const computeCapsVer = async ({ identities, features }: DiscoInfo) => {
  const text = [...identities.map(identityKey).sort(), ...[...features].sort()]
    .map((s) => `${s}<`)
    .join("");
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text)),
  );
  return btoa(String.fromCharCode(...digest));
};
