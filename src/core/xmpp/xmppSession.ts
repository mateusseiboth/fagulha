/**
 * Sessão XMPP do Fagulha: orquestra o login, distribui o que chega e monta o que sai.
 *
 * Não conhece React nem a store: recebe uma `XmppConnection` (o xmpp.js em produção, uma falsa
 * nos testes) e devolve tudo por um `SessionSink`. Decisão de cadeado, formato do Dino e
 * stanzas ficam nos módulos próprios; aqui só se compõe.
 */
import { buildForwardFallback } from "@core/chat/forward";
import { hideSpoilers } from "@core/chat/markdown";
import { originalIdOf } from "@core/chat/messageEdit";
import { referenceIdOf } from "@core/chat/messageReactions";
import {
  buildPollFallback,
  serializePoll,
  type PollContent,
  type VoteEvent,
} from "@core/chat/poll";
import { createStickerPubsub } from "@core/stickers/stickerPubsub";
import { chooseStickerTransport } from "@core/stickers/stickerPolicy";
import type { Element } from "@xmpp/xml";
import type { ChatContent } from "@core/chat/chatContent";
import {
  encodeOutgoingBody,
  serializeDinoContent,
  type MessageContent,
} from "@core/dino/dinoContent";
import {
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
import type { IncomingFileStore, TransferNative } from "@core/transfer/transferNative";
import {
  buildChatState,
  buildDisplayedMarker,
  buildReceipt,
  buildReceivedMarker,
  buildOutgoingMessage,
  buildReactions,
  buildPollVote,
  buildReplyFallback,
  buildRetraction,
  parseIncomingMessage,
  type AlertMessage,
  type ChatMessage,
  type ForwardRef,
  type ReplyRef,
  type ChatState,
  type IncomingStanza,
  type Marker,
  type MessageType,
  type ReactionEvent,
  type RetractionEvent,
} from "@core/xmpp/stanzas/message";
import { buildPasswordChange } from "@core/xmpp/stanzas/register";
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
  parseVcardInfo,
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
  onMarker(marker: { conversationId: string; mine: boolean; id: string; marker: Marker }): void;
  onReaction(reaction: ReactionEvent): void;
  onRetraction(retraction: RetractionEvent): void;
  onVote(vote: VoteEvent): void;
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
  /** Rust: sockets e arquivos da transferência. Sem ele, arquivo só por IBB. */
  transferNative?: TransferNative;
  /** Onde o IBB recebido é gravado. Sem ele, junta na memória. */
  incomingFiles?: IncomingFileStore;
  /** Prazo para o SOCKS5 ou o IBB abrir depois de aceitar um arquivo (testes encurtam). */
  streamOpenTimeoutMs?: number;
  newId?: () => string;
  now?: () => number;
}

export interface SendRequest {
  conversationId: string;
  kind: ConversationKind;
  content: MessageContent;
  replyTo?: ChatMessage;
  /** Encaminhada: quem escreveu a original. */
  forwardedFrom?: ForwardRef;
  /** Edição: a mensagem minha que este conteúdo troca. A resposta citada dela é mantida. */
  correct?: ChatMessage;
  /** Parte de uma mensagem em massa. */
  mass?: boolean;
}

const HISTORY_PAGE_SIZE = 50;
const ARCHIVE_PAGE_SIZE = 100;

/** Depois de tantas páginas só de repetidas, pula por tempo em vez de página a página. */
const REPEATED_PAGES_BEFORE_TIME_JUMP = 2;

/**
 * Próxima consulta para trás. Rajada arquivada no mesmo segundo (fila offline despejada) é
 * atravessada de uma vez pedindo "o que foi arquivado antes deste segundo".
 */
const nextCursor = (
  result: { first?: string; messages: ChatMessage[] },
  repeatedPages: number,
): { before?: string; end?: string } => {
  const archived = result.messages
    .map((m) => m.archivedAt)
    .filter((t): t is number => t !== undefined);
  if (repeatedPages < REPEATED_PAGES_BEFORE_TIME_JUMP || archived.length === 0)
    return result.first ? { before: result.first } : {};
  return { end: new Date(Math.min(...archived) - 1000).toISOString() };
};

/** Páginas puladas de uma vez procurando mensagem nova (40 x 50 = 2000 repetidas). */
const OLDER_MAX_PAGES = 40;

/** Consultas ao arquivo ao mesmo tempo quando monta a lista lateral (33 contatos = 9 rodadas). */
const LAST_MESSAGE_PARALLEL = 4;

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
  // O spoiler citado não pode aparecer aberto no Dino e no Spark.
  text: (c) => hideSpoilers(c.text),
  sticker: () => "[figurinha]",
  event: () => "[efeito]",
  // O Dino cita arquivo pelo nome.
  file: (c) => c.name,
  poll: (c) => `📊 ${c.question}`,
};

const quoteOf = (content: ChatContent) =>
  (QUOTE_BY_KIND[content.kind] as (c: ChatContent) => string)(content);

const isAttention = (content: MessageContent) =>
  content.kind === "event" && content.event === "attention";

const replyRefOf = ({ replyTo, correct }: SendRequest): ReplyRef | undefined => {
  if (correct) return correct.replyTo;
  if (!replyTo) return undefined;
  return { id: referenceIdOf(replyTo), to: replyTo.from, quote: quoteOf(replyTo.content) };
};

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
    ...(options.transferNative ? { native: options.transferNative } : {}),
    ...(options.incomingFiles ? { store: options.incomingFiles } : {}),
    ...(options.streamOpenTimeoutMs ? { streamOpenTimeoutMs: options.streamOpenTimeoutMs } : {}),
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
    // Reação e "apagar" do histórico vão direto: o estado deles não depende da ordem.
    reaction: (s) => sink.onReaction(s.reaction),
    retraction: (s) => sink.onRetraction(s.retraction),
    vote: (s) => sink.onVote(s.vote),
    chatState: (s) => sink.onChatState(s.from, s.state),
    marker: ({ kind: _kind, ...marker }) => sink.onMarker(marker),
    error: (s) => sink.onDeliveryError(s.id, s.from, s.condition),
    ignored: () => {},
  };

  /**
   * "Chegou" para quem pediu: chat marker (Dino) e/ou recibo XEP-0184 (Spark). Só para o que
   * chegou de verdade NESTA sessão: carbon e histórico já foram confirmados pelo outro aparelho.
   */
  const acknowledge = async (el: Element, parsed: IncomingStanza) => {
    if (parsed.kind !== "message" || parsed.queryId || parsed.message.carbon) return;
    if (
      parsed.message.direction !== "in" ||
      parsed.message.type !== "chat" ||
      !el.attrs.from ||
      !el.attrs.id
    )
      return;
    if (el.getChild("markable", NS.CHAT_MARKERS))
      await connection.send(buildReceivedMarker(el.attrs.from, el.attrs.id));
    if (el.getChild("request", NS.RECEIPTS))
      await connection.send(buildReceipt(el.attrs.from, el.attrs.id));
  };

  const handleMessage = async (el: Element) => {
    const parsed = await parseIncomingMessage(el, parseContext);
    (INCOMING_HANDLERS[parsed.kind] as (s: IncomingStanza) => void)(parsed);
    await acknowledge(el, parsed);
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
      me: connection.me,
      peer: conversationId,
    });

  const buildReply = (request: SendRequest) => {
    const ref = replyRefOf(request);
    if (!ref) return undefined;
    return {
      ref,
      to: ref.to ?? request.conversationId,
      id: ref.id,
      fallback: ref.quote === undefined ? "" : buildReplyFallback(ref.quote),
    };
  };

  /**
   * Figurinha inline que não caberia no histórico (encaminhada, agendada, resposta automática) vai
   * pelo PubSub, como no composer: acima do limite do MAM ela sumiria ao reabrir a conversa.
   */
  const toArchivable = async (
    content: MessageContent,
    encrypt: boolean,
  ): Promise<MessageContent> => {
    if (content.kind !== "sticker" || content.sticker.source !== "inline") return content;
    const size = Math.floor((content.sticker.data.length * 3) / 4);
    if (chooseStickerTransport({ size, encrypt }) === "inline") return content;
    return { kind: "sticker", sticker: await stickers.publish(content.sticker) };
  };

  const sendMessage = async (request: SendRequest): Promise<ChatMessage> => {
    const id = newId();
    const type = MESSAGE_TYPE_BY_KIND[request.kind];
    const encrypt = isEncrypted(request.conversationId, request.kind);
    const reply = buildReply(request);
    const replaces = request.correct ? originalIdOf(request.correct) : undefined;
    const forward = request.forwardedFrom;
    const forwardFallback = forward ? buildForwardFallback(forward.name) : "";
    const content = await toArchivable(request.content, encrypt);
    const plain = (reply?.fallback ?? "") + forwardFallback + serializeDinoContent(content);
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
        ...(request.mass ? { mass: true } : {}),
        ...(replaces ? { replaces } : {}),
        ...(reply
          ? {
              reply: {
                to: reply.to,
                id: reply.id,
                fallbackLength: Array.from(reply.fallback).length,
              },
            }
          : {}),
        ...(forward
          ? { forward: { ...forward, fallbackLength: Array.from(forwardFallback).length } }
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
      ...(reply ? { replyTo: reply.ref } : {}),
      ...(replaces ? { replaces } : {}),
      ...(forward ? { forwardedFrom: forward } : {}),
      ...(request.mass ? { mass: true } : {}),
    };
  };

  /** Troca a minha lista de reações à mensagem (vazia tira todas). Devolve o evento para a tela. */
  const sendReaction = async (
    message: ChatMessage,
    emojis: readonly string[],
  ): Promise<ReactionEvent> => {
    const targetId = referenceIdOf(message);
    await connection.send(
      buildReactions({
        id: newId(),
        to: message.conversationId,
        type: message.type,
        targetId,
        emojis,
      }),
    );
    return {
      conversationId: message.conversationId,
      targetId,
      actor: "me",
      emojis: [...emojis],
      timestamp: now(),
    };
  };

  /**
   * Enquete: corpo legível para o Spark e o Dino e o `<poll>` para o Fagulha, os dois cifrados
   * quando a conversa está com cadeado.
   */
  const sendPoll = async (request: {
    conversationId: string;
    kind: ConversationKind;
    poll: PollContent;
  }): Promise<ChatMessage> => {
    const id = newId();
    const type = MESSAGE_TYPE_BY_KIND[request.kind];
    const encrypt = isEncrypted(request.conversationId, request.kind);
    const encode = (text: string) => encodeOutgoingBody({ kind: "text", text }, { encrypt });
    await connection.send(
      buildOutgoingMessage({
        id,
        to: request.conversationId,
        type,
        body: await encode(buildPollFallback(request.poll)),
        poll: await encode(serializePoll(request.poll)),
      }),
    );
    return {
      id,
      conversationId: request.conversationId,
      from: connection.me,
      direction: "out",
      type,
      timestamp: now(),
      content: request.poll,
      encrypted: encrypt,
    };
  };

  /** Troca o meu voto na enquete (vazio tira). Devolve o evento para a tela. */
  const sendVote = async (message: ChatMessage, options: readonly string[]): Promise<VoteEvent> => {
    const targetId = referenceIdOf(message);
    await connection.send(
      buildPollVote({
        id: newId(),
        to: message.conversationId,
        type: message.type,
        targetId,
        options,
      }),
    );
    return {
      conversationId: message.conversationId,
      targetId,
      actor: "me",
      options: [...options],
      timestamp: now(),
    };
  };

  /** Apaga a minha mensagem para todos (XEP-0424). */
  const retractMessage = async (message: ChatMessage): Promise<RetractionEvent> => {
    const targetId = referenceIdOf(message);
    await connection.send(
      buildRetraction({ id: newId(), to: message.conversationId, type: message.type, targetId }),
    );
    return { conversationId: message.conversationId, targetId, actor: "me", timestamp: now() };
  };

  const fetchContactInfo = async (jid: string) =>
    parseVcardInfo(await connection.request(buildVcardQuery(jid)));

  /** XEP-0077 com a sessão aberta. A senha vai como texto: o servidor não tem TLS. */
  const changePassword = async (password: string) => {
    const [username = "", domain = ""] = connection.me.split("@");
    await connection.request(buildPasswordChange({ domain, username, password }));
  };

  /** Uma página do arquivo do servidor (MAM). Sem `with` nem `room`, é o meu arquivo inteiro. */
  const queryArchive = async (
    target: { with?: string; room?: string; start?: string; end?: string },
    before?: string,
    max = HISTORY_PAGE_SIZE,
  ) => {
    const queryId = newId();
    const collected: ChatMessage[] = [];
    historyCollectors.set(queryId, collected);
    try {
      const query = buildMamQuery({ queryId, ...target, max, ...(before ? { before } : {}) });
      const fin = parseMamFin(await connection.request(query));
      return { ...fin, messages: collected.toSorted((a, b) => a.timestamp - b.timestamp) };
    } finally {
      historyCollectors.delete(queryId);
    }
  };

  /**
   * Última mensagem de cada contato: é o que monta a lista lateral de verdade. Ler só as N mais
   * recentes do arquivo inteiro traz uma conversa só quando ela foi movimentada no dia.
   */
  const loadLastMessages = async (jids: readonly string[], parallel = LAST_MESSAGE_PARALLEL) => {
    const pending = [...jids];
    const found: ChatMessage[] = [];
    const worker = async () => {
      for (let jid = pending.shift(); jid; jid = pending.shift()) {
        const page = await queryArchive({ with: jid }, undefined, 1).catch(() => undefined);
        found.push(...(page?.messages ?? []));
      }
    };
    await Promise.all(Array.from({ length: parallel }, worker));
    return found;
  };

  const loadHistoryUntil = ({
    conversationId,
    kind,
    before,
    end,
  }: {
    conversationId: string;
    kind: ConversationKind;
    before?: string;
    end?: string;
  }) => queryArchive({ ...HISTORY_TARGET[kind](conversationId), ...(end ? { end } : {}) }, before);

  const loadHistory = ({
    conversationId,
    kind,
    before,
  }: {
    conversationId: string;
    kind: ConversationKind;
    before?: string;
  }) => queryArchive(HISTORY_TARGET[kind](conversationId), before);

  /**
   * Uma página do arquivo para o índice da busca: o meu inteiro (`{}`, todas as diretas) ou o de
   * uma sala (`{ room }`). Páginas maiores: é leitura em segundo plano, não a rolagem da tela.
   */
  const loadArchivePage = (target: { room?: string }, before?: string, max = ARCHIVE_PAGE_SIZE) =>
    queryArchive(target, before, max);

  /**
   * Página anterior com algo NOVO. Um cliente que reenvia a mesma mensagem em loop (o Dino do
   * Camila mandou o mesmo "4" milhares de vezes com o mesmo id) enche páginas inteiras de
   * repetidas: sem pular, a rolagem não acha nada novo e parece travada.
   */
  const loadOlder = async ({
    conversationId,
    kind,
    before,
    end,
    isKnown,
    maxPages = OLDER_MAX_PAGES,
  }: {
    conversationId: string;
    kind: ConversationKind;
    before?: string;
    /** Só o arquivado até este instante (ISO): a página antes do que o banco local já tem. */
    end?: string;
    isKnown: (message: ChatMessage) => boolean;
    maxPages?: number;
  }) => {
    const messages: ChatMessage[] = [];
    let cursor: { before?: string; end?: string } = {
      ...(before ? { before } : {}),
      ...(end ? { end } : {}),
    };
    let repeatedPages = 0;
    for (let page = 1; ; page += 1) {
      const result = await loadHistoryUntil({ conversationId, kind, ...cursor });
      messages.push(...result.messages);
      const found = result.messages.some((m) => !isKnown(m));
      if (found || result.complete || !result.first || page >= maxPages)
        return { ...result, messages };
      repeatedPages += 1;
      cursor = nextCursor(result, repeatedPages);
    }
  };

  /**
   * Tudo o que o servidor guardou da conversa direta entre dois instantes, do mais novo para trás.
   * É com isto que a importação do Spark descobre o que o servidor já tem.
   */
  const loadArchiveRange = async ({
    jid,
    start,
    end,
  }: {
    jid: string;
    start: number;
    end: number;
  }) => {
    const target = {
      with: jid,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
    };
    const all: ChatMessage[] = [];
    let before: string | undefined;
    for (;;) {
      const page = await queryArchive(target, before, ARCHIVE_PAGE_SIZE);
      all.push(...page.messages);
      if (page.complete || !page.first || page.messages.length === 0) return all;
      before = page.first;
    }
  };

  /**
   * Mensagens recentes de TODAS as conversas diretas, para montar a lista lateral ao entrar
   * (o Dino faz o mesmo). Para na página que o servidor disser que é a última.
   */
  const loadRecentMessages = async ({ pages }: { pages: number }) => {
    const all: ChatMessage[] = [];
    let before: string | undefined;
    for (let page = 0; page < pages; page += 1) {
      const result = await queryArchive({}, before);
      all.push(...result.messages);
      if (result.complete || !result.first) break;
      before = result.first;
    }
    return all;
  };

  /**
   * Mensagem em massa: uma mensagem normal para cada destinatário, com o cadeado de cada conversa.
   * NÃO usar o XEP-0033: o `MulticastRouter` do Openfire 5.1.2 passa o MESMO objeto para todos os
   * destinatários, e quando um recusa (lista de privacidade) o roteador o transforma em erro; os
   * seguintes do laço ficavam sem a mensagem.
   */
  const sendToMany = async ({
    recipients,
    content,
  }: {
    recipients: readonly string[];
    content: MessageContent;
  }) => {
    const sent: ChatMessage[] = [];
    const failed: string[] = [];
    for (const jid of recipients)
      await sendMessage({ conversationId: jid, kind: "direct", content, mass: true }).then(
        (message) => void sent.push(message),
        () => void failed.push(jid),
      );
    return { sent, failed };
  };

  const sendChatState = (to: string, state: ChatState, kind: ConversationKind = "direct") =>
    connection.send(buildChatState(to, state, MESSAGE_TYPE_BY_KIND[kind]));

  const markDisplayed = (message: ChatMessage) =>
    connection.send(
      buildDisplayedMarker(message.conversationId, referenceIdOf(message), message.type),
    );

  /** Tráfego mínimo para o servidor não derrubar a conexão ociosa (o Openfire corta em 300 s). */
  const ping = async () => {
    const domain = connection.me.split("@")[1] ?? connection.me;
    await connection.request(
      xml("iq", { type: "get", to: domain }, xml("ping", { xmlns: "urn:xmpp:ping" })),
    );
  };

  /** Pedaço de 700 KB numa rede lenta passa dos 30 s padrão. */
  const stickers = createStickerPubsub({
    me: connection.me,
    request: (iq) => connection.request(iq, 120_000),
  });

  return {
    stickers,
    ping,
    start,
    handleStanza,
    sendMessage,
    loadHistory,
    loadRecentMessages,
    loadLastMessages,
    loadOlder,
    loadArchivePage,
    loadArchiveRange,
    sendToMany,
    publishPresence,
    joinRoom,
    sendChatState,
    markDisplayed,
    fetchPhoto,
    fetchContactInfo,
    publishAvatar,
    sendReaction,
    sendPoll,
    sendVote,
    retractMessage,
    changePassword,
    sendFile: files.sendFile,
    sendFiles: files.sendFiles,
    cancelTransfer: files.cancelTransfer,
    resumeDownloads: files.resumeDownloads,
    respondToOffer: files.respondToOffer,
  };
};

export type XmppSession = ReturnType<typeof createXmppSession>;
