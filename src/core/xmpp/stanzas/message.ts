/**
 * Stanzas de mensagem: o que sai (direta, sala, massa, resposta) e o que chega.
 *
 * A leitura é uma cadeia de leitores (strategy): erro, carbon, MAM, alerta, mensagem com corpo,
 * estado de chat, marcador. O primeiro que reconhece a stanza decide o que ela é.
 */
import { xml, type Element } from "@xmpp/xml";
import type { ChatContent } from "@core/chat/chatContent";
import { decodeIncomingBody, type CharRange } from "@core/dino/dinoContent";
import { decryptDinoText } from "@core/dino/dinoCrypto";
import { parsePoll, type VoteEvent } from "@core/chat/poll";
import { bareJid, isSameBare, resourceOf } from "@core/xmpp/jid";
import { NS } from "@core/xmpp/namespaces";

export type MessageType = "chat" | "groupchat" | "normal";
export type Direction = "in" | "out";

export interface ReplyRef {
  id: string;
  to?: string;
  quote?: string;
}

/** Quem escreveu a mensagem encaminhada. */
export interface ForwardRef {
  jid: string;
  name: string;
}

export interface ChatMessage {
  id: string;
  /** Id que o servidor (MAM) ou a sala deu à mensagem. É por ele que se responde numa sala. */
  serverId?: string;
  conversationId: string;
  from: string;
  senderName?: string;
  direction: Direction;
  type: MessageType;
  timestamp: number;
  content: ChatContent;
  encrypted: boolean;
  replyTo?: ReplyRef;
  forwardedFrom?: ForwardRef;
  /** Quando o servidor arquivou (MAM). Diferente do horário quando a mensagem ficou offline. */
  archivedAt?: number;
  /** Cópia (XEP-0280) do que outro aparelho meu mandou ou recebeu. */
  carbon?: boolean;
  /** É uma correção (XEP-0308): id da mensagem que ela troca. */
  replaces?: string;
  /** Já corrigida: quando e por qual stanza (o "lido" do contato pode vir com o id da correção). */
  editedAt?: number;
  correctionId?: string;
  /** Saiu na mensagem em massa: a mesma mensagem foi para várias pessoas. */
  mass?: boolean;
  /** Veio de fora do servidor: histórico importado do Spark, guardado só neste computador. */
  importedFrom?: "spark";
}

export interface AlertMessage {
  id?: string;
  from: string;
  subject?: string;
  text: string;
  timestamp: number;
}

/**
 * Quem reagiu ou apagou: "me" (eu, de qualquer aparelho), "peer" (o contato da conversa direta) ou,
 * na sala, o JID do ocupante (sala/apelido).
 */
export type Actor = string;

/** XEP-0444: a lista inteira de reações de uma pessoa a uma mensagem (vazia tira todas). */
export interface ReactionEvent {
  conversationId: string;
  targetId: string;
  actor: Actor;
  emojis: string[];
  timestamp: number;
}

/** XEP-0424: o autor apagou a mensagem para todos. */
export interface RetractionEvent {
  conversationId: string;
  targetId: string;
  actor: Actor;
  timestamp: number;
}

export type ChatState = "active" | "composing" | "paused" | "inactive" | "gone";
export type Marker = "received" | "displayed" | "acknowledged";

export type IncomingStanza =
  | { kind: "message"; message: ChatMessage; queryId?: string }
  | { kind: "alert"; alert: AlertMessage }
  | { kind: "reaction"; reaction: ReactionEvent }
  | { kind: "retraction"; retraction: RetractionEvent }
  | { kind: "vote"; vote: VoteEvent }
  | { kind: "chatState"; from: string; state: ChatState }
  | { kind: "marker"; conversationId: string; mine: boolean; id: string; marker: Marker }
  | { kind: "error"; id?: string; from?: string; condition: string }
  | { kind: "ignored" };

export interface ParseContext {
  /** JID sem recurso da conta logada. */
  me: string;
  now?: () => number;
  /** Meu apelido na sala, para saber se a mensagem da sala é minha. */
  nickIn?: (room: string) => string | undefined;
}

// ── Envio ─────────────────────────────────────────────────────────────────────────

export const buildReplyFallback = (quoted: string) => `> ${quoted.replaceAll("\n", "\n> ")}\n`;

export interface OutgoingMessage {
  id: string;
  to: string;
  type: MessageType;
  /** Sem corpo só no buzz para quem não decifra (o Spark mostraria o texto do evento). */
  body?: string;
  reply?: { to: string; id: string; fallbackLength: number };
  forward?: ForwardRef & { fallbackLength: number };
  /** XEP-0224, o "buzz" do Spark. */
  attention?: boolean;
  /** XEP-0308: id da mensagem que esta corrige. */
  replaces?: string;
  /** Enquete: o JSON (`serializePoll`), cifrado junto com o corpo quando há cadeado. */
  poll?: string;
  /** Mensagem em massa: o Spark e o Dino ignoram o elemento, o Fagulha marca a bolha. */
  mass?: boolean;
}

const buildReplyElements = (reply?: OutgoingMessage["reply"]) => {
  if (!reply) return [];
  const reference = xml("reply", { xmlns: NS.REPLY, to: reply.to, id: reply.id });
  if (reply.fallbackLength === 0) return [reference];
  return [
    reference,
    xml(
      "fallback",
      { xmlns: NS.FALLBACK, for: NS.REPLY },
      xml("body", { start: 0, end: reply.fallbackLength }),
    ),
  ];
};

/** Etiqueta "Encaminhada de Fulano:" no corpo (fallback XEP-0428): o Spark mostra, o Fagulha esconde. */
const buildForwardElements = (forward?: OutgoingMessage["forward"]) => {
  if (!forward) return [];
  return [
    xml("forwarded-from", { xmlns: NS.FORWARD_FROM, jid: forward.jid, name: forward.name }),
    xml(
      "fallback",
      { xmlns: NS.FALLBACK, for: NS.FORWARD_FROM },
      xml("body", { start: 0, end: forward.fallbackLength }),
    ),
  ];
};

export const buildOutgoingMessage = ({
  id,
  to,
  type,
  body,
  reply,
  forward,
  attention,
  replaces,
  poll,
  mass,
}: OutgoingMessage) =>
  xml(
    "message",
    { id, to, type },
    body === undefined ? undefined : xml("body", {}, body),
    attention ? xml("attention", { xmlns: NS.ATTENTION }) : undefined,
    replaces ? xml("replace", { xmlns: NS.CORRECTION, id: replaces }) : undefined,
    poll === undefined ? undefined : xml("poll", { xmlns: NS.POLL }, poll),
    mass ? xml("mass", { xmlns: NS.MASS }) : undefined,
    xml("origin-id", { xmlns: NS.SID, id }),
    xml("markable", { xmlns: NS.CHAT_MARKERS }),
    xml("request", { xmlns: NS.RECEIPTS }),
    xml("active", { xmlns: NS.CHAT_STATES }),
    ...buildReplyElements(reply),
    ...buildForwardElements(forward),
  );

/** XEP-0444: sem corpo; `store` para o servidor guardar no histórico e entregar offline. */
export const buildReactions = ({
  id,
  to,
  type,
  targetId,
  emojis,
}: {
  id: string;
  to: string;
  type: MessageType;
  targetId: string;
  emojis: readonly string[];
}) =>
  xml(
    "message",
    { id, to, type },
    xml(
      "reactions",
      { xmlns: NS.REACTIONS, id: targetId },
      ...emojis.map((emoji) => xml("reaction", {}, emoji)),
    ),
    xml("store", { xmlns: NS.HINTS }),
  );

/** Voto na enquete: sem corpo (o Spark mostraria), a lista inteira das minhas opções. */
export const buildPollVote = ({
  id,
  to,
  type,
  targetId,
  options,
}: {
  id: string;
  to: string;
  type: MessageType;
  targetId: string;
  options: readonly string[];
}) =>
  xml(
    "message",
    { id, to, type },
    xml(
      "vote",
      { xmlns: NS.POLL, id: targetId },
      ...options.map((option) => xml("option", { id: option })),
    ),
    xml("store", { xmlns: NS.HINTS }),
  );

/** Aviso que aparece no lugar da mensagem para quem não entende o XEP-0424 (o Spark). */
export const RETRACTED_FALLBACK = "Mensagem apagada.";

/** XEP-0424 com corpo de aviso: o corpo faz o servidor guardar no histórico e o Spark avisar. */
export const buildRetraction = ({
  id,
  to,
  type,
  targetId,
}: {
  id: string;
  to: string;
  type: MessageType;
  targetId: string;
}) =>
  xml(
    "message",
    { id, to, type },
    xml("retract", { xmlns: NS.RETRACT, id: targetId }),
    xml("fallback", { xmlns: NS.FALLBACK, for: NS.RETRACT }),
    xml("body", {}, RETRACTED_FALLBACK),
    xml("store", { xmlns: NS.HINTS }),
  );

/** XEP-0033: um stanza só, o servidor entrega para cada um. `bcc` para ninguém ver a lista. */
export const buildChatState = (to: string, state: ChatState, type: MessageType = "chat") =>
  xml(
    "message",
    { to, type },
    xml(state, { xmlns: NS.CHAT_STATES }),
    xml("no-store", { xmlns: NS.HINTS }),
  );

export const buildReceivedMarker = (to: string, id: string) =>
  xml(
    "message",
    { to, type: "chat" },
    xml("received", { xmlns: NS.CHAT_MARKERS, id }),
    xml("store", { xmlns: NS.HINTS }),
  );

export const buildReceipt = (to: string, id: string) =>
  xml("message", { to }, xml("received", { xmlns: NS.RECEIPTS, id }));

export const buildDisplayedMarker = (to: string, id: string, type: MessageType = "chat") =>
  xml(
    "message",
    { to, type },
    xml("displayed", { xmlns: NS.CHAT_MARKERS, id }),
    xml("store", { xmlns: NS.HINTS }),
  );

// ── Leitura ───────────────────────────────────────────────────────────────────────

const MESSAGE_TYPES = new Set<string>(["chat", "groupchat", "normal"]);
const CHAT_STATES: readonly ChatState[] = ["active", "composing", "paused", "inactive", "gone"];
const MARKERS: readonly Marker[] = ["received", "displayed", "acknowledged"];

const readType = (el: Element): MessageType => {
  const type = el.attrs.type ?? "normal";
  return MESSAGE_TYPES.has(type) ? (type as MessageType) : "normal";
};

const readDelay = (...elements: Array<Element | undefined>) => {
  const stamp = elements.map((e) => e?.getChild("delay", NS.DELAY)?.attrs.stamp).find(Boolean);
  return stamp ? Date.parse(stamp) : undefined;
};

/** Trecho do corpo que só existe para quem não entende: citação da resposta ou etiqueta de encaminhada. */
const HIDDEN_FALLBACKS = new Set<string>([NS.REPLY, NS.FORWARD_FROM]);

const readFallbackRange = (el: Element): CharRange | undefined => {
  const fallback = el
    .getChildren("fallback", NS.FALLBACK)
    .find((f) => HIDDEN_FALLBACKS.has(String(f.attrs.for)));
  const body = fallback?.getChild("body");
  if (!body) return undefined;
  return { start: Number(body.attrs.start ?? 0), end: Number(body.attrs.end ?? 0) };
};

const readReply = (el: Element, quote?: string): ReplyRef | undefined => {
  const reply = el.getChild("reply", NS.REPLY);
  if (!reply?.attrs.id) return undefined;
  return {
    id: reply.attrs.id,
    ...(reply.attrs.to ? { to: reply.attrs.to } : {}),
    ...(quote ? { quote } : {}),
  };
};

const readForward = (el: Element): ForwardRef | undefined => {
  const forward = el.getChild("forwarded-from", NS.FORWARD_FROM);
  if (!forward?.attrs.jid) return undefined;
  return { jid: forward.attrs.jid, name: forward.attrs.name ?? forward.attrs.jid };
};

const readServerId = (el: Element, conversationId: string, type: MessageType) => {
  // Na sala vale o id que a SALA carimbou; na conversa direta, o do meu servidor.
  const by = type === "groupchat" ? conversationId : undefined;
  return el.getChildren("stanza-id", NS.SID).find((s) => !by || s.attrs.by === by)?.attrs.id;
};

const resolveDirection = (el: Element, type: MessageType, ctx: ParseContext): Direction => {
  const from = el.attrs.from ?? ctx.me;
  if (type === "groupchat") return resourceOf(from) === ctx.nickIn?.(bareJid(from)) ? "out" : "in";
  return isSameBare(from, ctx.me) ? "out" : "in";
};

const resolveConversation = (el: Element, type: MessageType, direction: Direction) => {
  const from = el.attrs.from ?? "";
  if (type === "groupchat" || direction === "in") return bareJid(from);
  return bareJid(el.attrs.to ?? from);
};

interface Envelope {
  /** Elementos que podem trazer o `<delay>` (o próprio e o `<forwarded>` do carbon/MAM). */
  delayFrom: Array<Element | undefined>;
  serverId?: string;
  queryId?: string;
  carbon?: boolean;
  archivedAt?: number;
}

/** `<poll>` de outro Fagulha. Formato inválido: a mensagem fica como o texto do corpo. */
const readPoll = async (el: Element) => {
  const payload = el.getChildText("poll", NS.POLL);
  return payload ? parsePoll(await decryptDinoText(payload)) : undefined;
};

const readChatMessage = async (
  el: Element,
  ctx: ParseContext,
  envelope: Envelope,
): Promise<IncomingStanza> => {
  const body = el.getChildText("body") ?? "";
  const type = readType(el);
  const direction = resolveDirection(el, type, ctx);
  const conversationId = resolveConversation(el, type, direction);
  const decoded = await decodeIncomingBody(body, readFallbackRange(el));
  const poll = await readPoll(el);
  const from = el.attrs.from ?? ctx.me;
  const replyTo = readReply(el, decoded.quote);
  const forwardedFrom = readForward(el);
  const replaces = el.getChild("replace", NS.CORRECTION)?.attrs.id;
  const serverId = envelope.serverId ?? readServerId(el, conversationId, type);
  const mass = !!el.getChild("mass", NS.MASS);

  const message: ChatMessage = {
    id:
      el.attrs.id ?? el.getChild("origin-id", NS.SID)?.attrs.id ?? serverId ?? crypto.randomUUID(),
    ...(serverId ? { serverId } : {}),
    conversationId,
    from,
    ...(type === "groupchat" ? { senderName: resourceOf(from) } : {}),
    direction,
    type,
    // O carimbo da própria mensagem (entrega offline) é a hora real do envio; o do arquivo
    // (MAM/carbon) é só quando o servidor guardou. O primeiro que existir vence.
    timestamp: readDelay(el, ...envelope.delayFrom) ?? (ctx.now ?? Date.now)(),
    content: poll ?? decoded.content,
    encrypted: decoded.encrypted,
    ...(replyTo ? { replyTo } : {}),
    ...(forwardedFrom ? { forwardedFrom } : {}),
    ...(replaces ? { replaces } : {}),
    ...(mass ? { mass } : {}),
    ...(envelope.carbon ? { carbon: true } : {}),
    ...(envelope.archivedAt ? { archivedAt: envelope.archivedAt } : {}),
  };
  return { kind: "message", message, ...(envelope.queryId ? { queryId: envelope.queryId } : {}) };
};

/** Eu de qualquer aparelho; na direta, o contato; na sala, o ocupante. */
const actorFrom = (direction: Direction, type: MessageType, from: string): Actor => {
  if (direction === "out") return "me";
  return type === "groupchat" ? from : "peer";
};

const readEmojis = (reactions: Element) =>
  reactions
    .getChildren("reaction")
    .map((r) => r.text().trim())
    .filter(Boolean);

type Modifier =
  | { kind: "retraction"; targetId: string }
  | { kind: "reaction"; targetId: string; emojis: string[] }
  | { kind: "vote"; targetId: string; options: string[] };

const findRetraction = (el: Element): Modifier | undefined => {
  const retractId = el.getChild("retract", NS.RETRACT)?.attrs.id;
  return retractId ? { kind: "retraction", targetId: retractId } : undefined;
};

const findReaction = (el: Element): Modifier | undefined => {
  const reactions = el.getChild("reactions", NS.REACTIONS);
  const targetId = reactions?.attrs.id;
  if (!reactions || !targetId) return undefined;
  return { kind: "reaction", targetId, emojis: readEmojis(reactions) };
};

const findVote = (el: Element): Modifier | undefined => {
  const vote = el.getChild("vote", NS.POLL);
  const targetId = vote?.attrs.id;
  if (!vote || !targetId) return undefined;
  const options = vote
    .getChildren("option")
    .map((o) => String(o.attrs.id ?? ""))
    .filter(Boolean);
  return { kind: "vote", targetId, options };
};

/** O "apagar" vem primeiro: ele traz corpo de aviso. */
const MODIFIER_FINDERS = [findRetraction, findReaction, findVote];

const findModifier = (el: Element): Modifier | undefined =>
  MODIFIER_FINDERS.map((find) => find(el)).find(Boolean);

const MODIFIER_STANZAS: {
  [K in Modifier["kind"]]: (
    base: RetractionEvent,
    modifier: Extract<Modifier, { kind: K }>,
  ) => IncomingStanza;
} = {
  retraction: (base) => ({ kind: "retraction", retraction: base }),
  reaction: (base, m) => ({ kind: "reaction", reaction: { ...base, emojis: m.emojis } }),
  vote: (base, m) => ({ kind: "vote", vote: { ...base, options: m.options } }),
};

/**
 * Reação ou "apagar": muda uma mensagem que já existe, não vira mensagem nova. Vem antes do corpo
 * porque o "apagar" traz um corpo de aviso.
 */
const readModifier = (
  el: Element,
  ctx: ParseContext,
  envelope: Envelope,
): IncomingStanza | undefined => {
  const modifier = findModifier(el);
  if (!modifier) return undefined;
  const type = readType(el);
  const direction = resolveDirection(el, type, ctx);
  const base = {
    conversationId: resolveConversation(el, type, direction),
    targetId: modifier.targetId,
    actor: actorFrom(direction, type, el.attrs.from ?? ctx.me),
    timestamp: readDelay(el, ...envelope.delayFrom) ?? (ctx.now ?? Date.now)(),
  };
  return (
    MODIFIER_STANZAS[modifier.kind] as (base: RetractionEvent, modifier: Modifier) => IncomingStanza
  )(base, modifier);
};

type StanzaReader = (
  el: Element,
  ctx: ParseContext,
) => Promise<IncomingStanza | undefined> | IncomingStanza | undefined;

const readError: StanzaReader = (el) => {
  if (el.attrs.type !== "error") return undefined;
  const condition =
    el
      .getChild("error")
      ?.getChildElements()
      .find((c) => c.getNS() === NS.STANZAS)?.name ?? "undefined-condition";
  return { kind: "error", id: el.attrs.id, from: el.attrs.from, condition };
};

const readForwardedMessage = (wrapper: Element | undefined) => {
  const forwarded = wrapper?.getChild("forwarded", NS.FORWARD);
  return {
    forwarded,
    inner: forwarded?.getChild("message", NS.CLIENT) ?? forwarded?.getChild("message"),
  };
};

const readCarbon: StanzaReader = (el, ctx) => {
  const wrapper = el.getChild("sent", NS.CARBONS) ?? el.getChild("received", NS.CARBONS);
  if (!wrapper) return undefined;
  // Carbon só vale vindo da minha própria conta; de outro remetente é tentativa de falsificação.
  if (!isSameBare(el.attrs.from ?? ctx.me, ctx.me)) return { kind: "ignored" };
  const { forwarded, inner } = readForwardedMessage(wrapper);
  if (!inner) return { kind: "ignored" };
  const modifier = readModifier(inner, ctx, { delayFrom: [forwarded] });
  if (modifier) return modifier;
  if (!inner.getChild("body")) return readCarbonMarker(inner, wrapper.name === "sent");
  return readChatMessage(inner, ctx, { delayFrom: [forwarded], carbon: true });
};

const readArchived: StanzaReader = (el, ctx) => {
  const result = el.getChild("result", NS.MAM);
  if (!result) return undefined;
  const { forwarded, inner } = readForwardedMessage(result);
  if (!inner) return { kind: "ignored" };
  const modifier = readModifier(inner, ctx, { delayFrom: [forwarded] });
  if (modifier) return modifier;
  if (!inner.getChild("body")) return { kind: "ignored" };
  const archivedAt = readDelay(forwarded);
  return readChatMessage(inner, ctx, {
    delayFrom: [forwarded],
    ...(archivedAt ? { archivedAt } : {}),
    ...(result.attrs.id ? { serverId: result.attrs.id } : {}),
    ...(result.attrs.queryid ? { queryId: result.attrs.queryid } : {}),
  });
};

const readAlert: StanzaReader = (el, ctx) => {
  if (el.attrs.type !== "headline") return undefined;
  const text = el.getChildText("body") ?? "";
  if (!text) return { kind: "ignored" };
  const subject = el.getChildText("subject") ?? undefined;
  return {
    kind: "alert",
    alert: {
      ...(el.attrs.id ? { id: el.attrs.id } : {}),
      from: el.attrs.from ?? "",
      ...(subject ? { subject } : {}),
      text,
      timestamp: readDelay(el) ?? (ctx.now ?? Date.now)(),
    },
  };
};

const readLiveModifier: StanzaReader = (el, ctx) => readModifier(el, ctx, { delayFrom: [] });

const readBody: StanzaReader = (el, ctx) => {
  if (!el.getChild("body")) return undefined;
  return readChatMessage(el, ctx, { delayFrom: [] });
};

/** Buzz do Spark: sem corpo, só o elemento. Vira o mesmo `/attention` do Dino. */
const readAttention: StanzaReader = async (el, ctx) => {
  if (!el.getChild("attention", NS.ATTENTION)) return undefined;
  const parsed = (await readChatMessage(el, ctx, { delayFrom: [] })) as Extract<
    IncomingStanza,
    { kind: "message" }
  >;
  return {
    ...parsed,
    message: { ...parsed.message, content: { kind: "event", event: "attention" } },
  };
};

const readChatState: StanzaReader = (el) => {
  const state = CHAT_STATES.find((s) => el.getChild(s, NS.CHAT_STATES));
  if (!state) return undefined;
  return { kind: "chatState", from: bareJid(el.attrs.from ?? ""), state };
};

/** Chat marker (Dino) ou recibo XEP-0184 (Spark): os dois dizem "chegou"/"leu" uma mensagem minha. */
const findMarker = (el: Element): { marker: Marker; id: string } | undefined => {
  const marker = MARKERS.find((m) => el.getChild(m, NS.CHAT_MARKERS)?.attrs.id);
  if (marker) return { marker, id: el.getChild(marker, NS.CHAT_MARKERS)?.attrs.id ?? "" };
  const receipt = el.getChild("received", NS.RECEIPTS)?.attrs.id;
  return receipt ? { marker: "received", id: receipt } : undefined;
};

const buildMarker = (
  el: Element,
  conversationId: string,
  mine: boolean,
): IncomingStanza | undefined => {
  const found = findMarker(el);
  return found ? { kind: "marker", conversationId, mine, ...found } : undefined;
};

const readMarker: StanzaReader = (el) => buildMarker(el, bareJid(el.attrs.from ?? ""), false);

/** Carbon sem corpo: marcador meu (li em outro aparelho) ou do contato para outro aparelho meu. */
const readCarbonMarker = (inner: Element, sent: boolean): IncomingStanza =>
  buildMarker(inner, bareJid((sent ? inner.attrs.to : inner.attrs.from) ?? ""), sent) ?? {
    kind: "ignored",
  };

const STANZA_READERS: readonly StanzaReader[] = [
  readError,
  readCarbon,
  readArchived,
  readAlert,
  readLiveModifier,
  readBody,
  readAttention,
  readMarker,
  readChatState,
];

export const parseIncomingMessage = async (
  el: Element,
  ctx: ParseContext,
): Promise<IncomingStanza> => {
  for (const read of STANZA_READERS) {
    const result = await read(el, ctx);
    if (result) return result;
  }
  return { kind: "ignored" };
};
