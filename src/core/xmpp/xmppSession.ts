/**
 * Sessão XMPP do Fagulha: orquestra o login, distribui o que chega e monta o que sai.
 *
 * Não conhece React nem a store: recebe uma `XmppConnection` (o xmpp.js em produção, uma falsa
 * nos testes) e devolve tudo por um `SessionSink`. Decisão de cadeado, formato do Dino e
 * stanzas ficam nos módulos próprios; aqui só se compõe.
 */
import type { Element } from "@xmpp/xml";
import type { ChatContent } from "@core/chat/chatContent";
import {
  encodeOutgoingBody,
  serializeDinoContent,
  type MessageContent,
} from "@core/dino/dinoContent";
import {
  groupRecipientsByEncryption,
  resolveEncryption,
  type ClientFamily,
  type ConversationKind,
  type LockSetting,
} from "@core/encryption/encryptionPolicy";
import type { ResolvedPresence } from "@core/presence/presencePolicy";
import { bareJid } from "@core/xmpp/jid";
import { NS } from "@core/xmpp/namespaces";
import { xml } from "@xmpp/xml";
import { buildMamQuery, parseMamFin } from "@core/xmpp/stanzas/mam";
import {
  createFileTransfers,
  type FileTransferConnection,
  type FileTransferSink,
} from "@core/transfer/fileTransfers";
import {
  buildChatState,
  buildDisplayedMarker,
  buildMulticastMessage,
  buildOutgoingMessage,
  buildReplyFallback,
  parseIncomingMessage,
  type AlertMessage,
  type ChatMessage,
  type ChatState,
  type IncomingStanza,
  type Marker,
  type MessageType,
} from "@core/xmpp/stanzas/message";
import {
  buildBookmarks2Query,
  buildLegacyBookmarksQuery,
  buildRoomJoin,
  parseBookmarks,
  type RoomBookmark,
} from "@core/xmpp/stanzas/muc";
import { buildPresence, parsePresence, type IncomingPresence } from "@core/xmpp/stanzas/presence";
import { buildRosterQuery, parseRoster, type RosterContact } from "@core/xmpp/stanzas/roster";
import {
  buildVcardQuery,
  buildVcardWithPhoto,
  parseVcardPhoto,
  type VcardPhoto,
} from "@core/xmpp/stanzas/vcard";

export type { IqSetHandler } from "@core/transfer/fileTransfers";

export interface XmppConnection extends FileTransferConnection {
  /** JID sem recurso da conta logada. */
  readonly me: string;
  send(element: Element): Promise<void>;
  request(element: Element, timeoutMs?: number): Promise<Element>;
}

export interface SessionSink extends FileTransferSink {
  onMessages(messages: ChatMessage[]): void;
  onAlert(alert: AlertMessage): void;
  onChatState(from: string, state: ChatState): void;
  onMarker(from: string, id: string, marker: Marker): void;
  onPresence(presence: IncomingPresence): void;
  onRoster(contacts: RosterContact[]): void;
  onBookmarks(bookmarks: RoomBookmark[]): void;
  onDeliveryError(id: string | undefined, from: string | undefined, condition: string): void;
}

export interface SessionOptions {
  connection: XmppConnection;
  sink: SessionSink;
  /** Apelido padrão nas salas. */
  nick: string;
  capsVer: string;
  /** Clientes conhecidos de cada contato (pela presença). Decide o cadeado automático. */
  clientsOf: (jid: string) => readonly ClientFamily[];
  lockOf: (conversationId: string) => LockSetting;
  /** Hash (SHA-1) da minha foto, publicado na presença. */
  photoHash?: string;
  /** JIDs completos dos recursos conectados do contato, do melhor para o pior. Arquivo vai para eles. */
  resourcesOf?: (jid: string) => readonly string[];
  newId?: () => string;
  now?: () => number;
}

export interface SendRequest {
  conversationId: string;
  kind: ConversationKind;
  content: MessageContent;
  replyTo?: ChatMessage;
}

const HISTORY_PAGE_SIZE = 50;

const MESSAGE_TYPE_BY_KIND: Record<ConversationKind, MessageType> = {
  direct: "chat",
  group: "groupchat",
};

/** Conversa direta filtra o MEU arquivo pelo contato; sala tem arquivo próprio, consultado nela. */
const HISTORY_TARGET: Record<ConversationKind, (id: string) => { with?: string; room?: string }> = {
  direct: (id) => ({ with: bareJid(id) }),
  group: (id) => ({ room: id }),
};

/** Texto que vai citado na resposta. Figurinha e evento não repetem o conteúdo (seria o base64 inteiro). */
const QUOTE_BY_KIND: {
  [K in ChatContent["kind"]]: (c: Extract<ChatContent, { kind: K }>) => string;
} = {
  text: (c) => c.text,
  sticker: () => "[figurinha]",
  event: () => "[efeito]",
  // O Dino cita arquivo pelo nome.
  file: (c) => c.name,
};

const quoteOf = (content: ChatContent) =>
  (QUOTE_BY_KIND[content.kind] as (c: ChatContent) => string)(content);

const isAttention = (content: MessageContent) =>
  content.kind === "event" && content.event === "attention";

/** Na sala vale o id que a sala carimbou; na conversa direta, o id da stanza. */
const replyIdOf = (message: ChatMessage) =>
  message.type === "groupchat" ? (message.serverId ?? message.id) : message.id;

export const createXmppSession = (options: SessionOptions) => {
  const { connection, sink } = options;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const now = options.now ?? Date.now;
  const roomNicks = new Map<string, string>();
  const historyCollectors = new Map<string, ChatMessage[]>();
  const files = createFileTransfers({
    connection,
    sink,
    resourcesOf: options.resourcesOf ?? (() => []),
    newId,
  });

  const parseContext = { me: connection.me, now, nickIn: (room: string) => roomNicks.get(room) };

  const INCOMING_HANDLERS: {
    [K in IncomingStanza["kind"]]: (s: Extract<IncomingStanza, { kind: K }>) => void;
  } = {
    message: (s) => {
      const collector = s.queryId ? historyCollectors.get(s.queryId) : undefined;
      if (collector) return void collector.push(s.message);
      sink.onMessages([s.message]);
    },
    alert: (s) => sink.onAlert(s.alert),
    chatState: (s) => sink.onChatState(s.from, s.state),
    marker: (s) => sink.onMarker(s.from, s.id, s.marker),
    error: (s) => sink.onDeliveryError(s.id, s.from, s.condition),
    ignored: () => {},
  };

  const handleMessage = async (el: Element) => {
    const parsed = await parseIncomingMessage(el, parseContext);
    (INCOMING_HANDLERS[parsed.kind] as (s: IncomingStanza) => void)(parsed);
  };

  const STANZA_HANDLERS: Record<string, (el: Element) => Promise<void> | void> = {
    message: handleMessage,
    presence: (el) => sink.onPresence(parsePresence(el)),
  };

  const handleStanza = async (el: Element) => STANZA_HANDLERS[el.name]?.(el);

  const enableCarbons = () =>
    connection.request(xml("iq", { type: "set" }, xml("enable", { xmlns: NS.CARBONS })));

  const loadRoster = async () =>
    sink.onRoster(parseRoster(await connection.request(buildRosterQuery())));

  const joinRoom = async (room: string, nick = options.nick) => {
    roomNicks.set(room, nick);
    await connection.send(buildRoomJoin({ room, nick }));
  };

  const requestOrEmpty = (el: Element) =>
    connection.request(el).catch(() => xml("iq", { type: "result" }));

  const loadBookmarks = async () => {
    const responses = await Promise.all([
      requestOrEmpty(buildLegacyBookmarksQuery()),
      requestOrEmpty(buildBookmarks2Query()),
    ]);
    const unique = new Map(responses.flatMap(parseBookmarks).map((b) => [b.room, b] as const));
    const bookmarks = [...unique.values()];
    sink.onBookmarks(bookmarks);
    await Promise.all(bookmarks.filter((b) => b.autojoin).map((b) => joinRoom(b.room, b.nick)));
  };

  let lastPresence: ResolvedPresence | undefined;
  let photoHash: string | undefined = options.photoHash;

  const publishPresence = (presence: ResolvedPresence) => {
    lastPresence = presence;
    return connection.send(
      buildPresence(presence, { capsVer: options.capsVer, ...(photoHash ? { photoHash } : {}) }),
    );
  };

  const fetchPhoto = async (jid: string) =>
    parseVcardPhoto(await connection.request(buildVcardQuery(jid)));

  /** Grava a foto no MEU vCard (mantendo os outros campos) e avisa os contatos pelo hash na presença. */
  const publishAvatar = async (photo: VcardPhoto, hash: string) => {
    const current = await connection.request(buildVcardQuery()).catch(() => undefined);
    await connection.request(buildVcardWithPhoto(current, photo));
    photoHash = hash;
    if (lastPresence) await publishPresence(lastPresence);
  };

  const start = async (presence: ResolvedPresence) => {
    await enableCarbons().catch(() => undefined);
    await loadRoster();
    await publishPresence(presence);
    await loadBookmarks();
  };

  const isEncrypted = (conversationId: string, kind: ConversationKind) =>
    resolveEncryption({
      lock: options.lockOf(conversationId),
      kind,
      clients: options.clientsOf(conversationId),
    });

  const buildReply = (replyTo: ChatMessage | undefined) => {
    if (!replyTo) return undefined;
    const quote = quoteOf(replyTo.content);
    const fallback = buildReplyFallback(quote);
    return { quote, fallback, to: replyTo.from, id: replyIdOf(replyTo) };
  };

  const sendMessage = async (request: SendRequest): Promise<ChatMessage> => {
    const id = newId();
    const type = MESSAGE_TYPE_BY_KIND[request.kind];
    const encrypt = isEncrypted(request.conversationId, request.kind);
    const reply = buildReply(request.replyTo);
    const plain = (reply?.fallback ?? "") + serializeDinoContent(request.content);
    const body = await encodeOutgoingBody({ kind: "text", text: plain }, { encrypt });
    const attention = isAttention(request.content);

    await connection.send(
      buildOutgoingMessage({
        id,
        to: request.conversationId,
        type,
        // Buzz para quem não decifra (Spark) vai sem corpo: ele mostraria o texto do evento.
        ...(attention && !encrypt ? {} : { body }),
        attention,
        ...(reply
          ? {
              reply: {
                to: reply.to,
                id: reply.id,
                fallbackLength: Array.from(reply.fallback).length,
              },
            }
          : {}),
      }),
    );

    return {
      id,
      conversationId: request.conversationId,
      from: connection.me,
      direction: "out",
      type,
      timestamp: now(),
      content: request.content,
      encrypted: encrypt,
      ...(reply ? { replyTo: { id: reply.id, to: reply.to, quote: reply.quote } } : {}),
    };
  };

  const loadHistory = async ({
    conversationId,
    kind,
    before,
  }: {
    conversationId: string;
    kind: ConversationKind;
    before?: string;
  }) => {
    const queryId = newId();
    const collected: ChatMessage[] = [];
    historyCollectors.set(queryId, collected);
    try {
      const query = buildMamQuery({
        queryId,
        ...HISTORY_TARGET[kind](conversationId),
        max: HISTORY_PAGE_SIZE,
        ...(before ? { before } : {}),
      });
      const fin = parseMamFin(await connection.request(query));
      return { ...fin, messages: collected.toSorted((a, b) => a.timestamp - b.timestamp) };
    } finally {
      historyCollectors.delete(queryId);
    }
  };

  const sendMulticast = async ({
    recipients,
    content,
  }: {
    recipients: ReadonlyArray<{ jid: string; clients: readonly ClientFamily[] }>;
    content: MessageContent;
  }) => {
    const server = connection.me.split("@")[1] ?? connection.me;
    const groups = groupRecipientsByEncryption(recipients);
    const batches = [
      { jids: groups.encrypted, encrypt: true },
      { jids: groups.plain, encrypt: false },
    ].filter((b) => b.jids.length > 0);

    for (const batch of batches) {
      const body = await encodeOutgoingBody(content, { encrypt: batch.encrypt });
      await connection.send(
        buildMulticastMessage({ id: newId(), server, recipients: batch.jids, body }),
      );
    }
  };

  const sendChatState = (to: string, state: ChatState, kind: ConversationKind = "direct") =>
    connection.send(buildChatState(to, state, MESSAGE_TYPE_BY_KIND[kind]));

  const markDisplayed = (message: ChatMessage) =>
    connection.send(buildDisplayedMarker(message.conversationId, replyIdOf(message), message.type));

  return {
    start,
    handleStanza,
    sendMessage,
    loadHistory,
    sendMulticast,
    publishPresence,
    joinRoom,
    sendChatState,
    markDisplayed,
    fetchPhoto,
    publishAvatar,
    sendFile: files.sendFile,
    respondToOffer: files.respondToOffer,
  };
};

export type XmppSession = ReturnType<typeof createXmppSession>;
