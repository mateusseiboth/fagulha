/** Namespaces XMPP usados pelo Fagulha. Um lugar só, para não ter string solta espalhada. */
export const NS = {
  CLIENT: "jabber:client",
  ROSTER: "jabber:iq:roster",
  VERSION: "jabber:iq:version",
  PRIVATE: "jabber:iq:private",
  BOOKMARKS_LEGACY: "storage:bookmarks",
  BOOKMARKS2: "urn:xmpp:bookmarks:1",
  CARBONS: "urn:xmpp:carbons:2",
  FORWARD: "urn:xmpp:forward:0",
  DELAY: "urn:xmpp:delay",
  MAM: "urn:xmpp:mam:2",
  RSM: "http://jabber.org/protocol/rsm",
  DATA_FORMS: "jabber:x:data",
  SID: "urn:xmpp:sid:0",
  REPLY: "urn:xmpp:reply:0",
  FALLBACK: "urn:xmpp:fallback:0",
  /** Nosso: quem escreveu a mensagem encaminhada. */
  FORWARD_FROM: "urn:fagulha:forward:0",
  /** Nosso: enquete e voto (`@core/chat/poll`). */
  POLL: "urn:fagulha:poll:0",
  /** Nosso: a mensagem saiu na mensagem em massa (`sendToMany`). */
  MASS: "urn:fagulha:mass:0",
  /** XEP-0308: correção (edição) de mensagem. */
  CORRECTION: "urn:xmpp:message-correct:0",
  /** XEP-0444: reações com emoji. */
  REACTIONS: "urn:xmpp:reactions:0",
  /** XEP-0424: apagar mensagem para todos. */
  RETRACT: "urn:xmpp:message-retract:1",
  /** XEP-0077: troca de senha. */
  REGISTER: "jabber:iq:register",
  CHAT_STATES: "http://jabber.org/protocol/chatstates",
  CHAT_MARKERS: "urn:xmpp:chat-markers:0",
  RECEIPTS: "urn:xmpp:receipts",
  ADDRESS: "http://jabber.org/protocol/address",
  CAPS: "http://jabber.org/protocol/caps",
  DISCO_INFO: "http://jabber.org/protocol/disco#info",
  DISCO_ITEMS: "http://jabber.org/protocol/disco#items",
  IDLE: "urn:xmpp:idle:1",
  MUC: "http://jabber.org/protocol/muc",
  MUC_USER: "http://jabber.org/protocol/muc#user",
  PUBSUB: "http://jabber.org/protocol/pubsub",
  PUBSUB_OWNER: "http://jabber.org/protocol/pubsub#owner",
  STANZAS: "urn:ietf:params:xml:ns:xmpp-stanzas",
  HINTS: "urn:xmpp:hints",
  /** XEP-0224: o "buzz" do Spark. */
  ATTENTION: "urn:xmpp:attention:0",
  VCARD: "vcard-temp",
  VCARD_UPDATE: "vcard-temp:x:update",
} as const;
