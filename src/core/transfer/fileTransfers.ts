/**
 * Arquivos, composto na sessão XMPP.
 *
 * Envio, na ordem de preferência:
 * 1. Fagulha ↔ Fagulha: modo nativo (HTTP na rede local, `@core/transfer/nativeOffers`), quando o
 *    recurso do outro lado anuncia `urn:fagulha:transfer:0`;
 * 2. SI (XEP-0096) com SOCKS5 Bytestreams (XEP-0065): direto entre os computadores, depois pelo
 *    proxy do Openfire (`@core/transfer/bytestreamSender`);
 * 3. IBB (XEP-0047), o caminho lento, como último recurso.
 * A oferta vai para cada recurso conectado do contato, na ordem, até um aceitar. Sem HTTP Upload,
 * o contato PRECISA estar conectado.
 *
 * Recebimento: a oferta fica pendurada até o usuário (ou o aceite automático) decidir; só a oferta
 * aceita pode abrir sessão. O arquivo vai para o disco pelo Rust (SOCKS5 e nativo) ou em lotes
 * pela `IncomingFileStore` (IBB). Sem store (testes antigos), o IBB junta na memória como antes.
 */
import { xml, type Element } from "@xmpp/xml";
import { sendViaBytestreams, StreamBrokenError } from "@core/transfer/bytestreamSender";
import { createIbbFileReceiver } from "@core/transfer/ibbFileReceiver";
import { createIbbReceiver, type IbbResult } from "@core/transfer/ibbReceiver";
import { sendViaIbb } from "@core/transfer/ibbSender";
import { createNativeOffers, NativeUnreachableError } from "@core/transfer/nativeOffers";
import {
  chooseAcceptMethods,
  planSendMethods,
  type TransferMethod,
} from "@core/transfer/streamMethods";
import {
  FileDeclinedError,
  RecipientOfflineError,
  TransferCancelledError,
} from "@core/transfer/transferErrors";
import {
  UNAVAILABLE_NATIVE,
  type FileSource,
  type IncomingFileStore,
  type TransferNative,
} from "@core/transfer/transferNative";
import { formatBytes, isSlowPathTooLarge } from "@core/transfer/transferPolicy";
import { NS } from "@core/xmpp/namespaces";
import {
  buildProxyInfoQuery,
  buildStreamhostUsed,
  BYTESTREAMS_NS,
  computeDstAddr,
  parseProxyStreamhost,
  parseStreamhostsQuery,
  type Streamhost,
} from "@core/xmpp/stanzas/bytestreams";
import {
  buildIbbClose,
  buildSiAccept,
  buildSiOffer,
  IBB_NS,
  parseIbb,
  parseSiAcceptedMethods,
  parseSiOffer,
  parseSiOfferMethods,
  SI_NS,
  type FileOffer,
} from "@core/xmpp/stanzas/fileTransfer";

export { FileDeclinedError, RecipientOfflineError, TransferCancelledError };

/** Devolve o filho do IQ de resposta, um `<error>`, ou `true` para resultado vazio. */
export type IqSetHandler = (iq: Element) => Promise<Element | true>;

export interface FileTransferConnection {
  request(element: Element, timeoutMs?: number): Promise<Element>;
  onIqSet?(ns: string, name: string, handler: IqSetHandler): void;
  /** JID completo da sessão (com o recurso): entra no DST.ADDR do SOCKS5. */
  readonly fullJid?: string;
}

export interface FileTransferSink {
  onFileOffer?(offer: FileOffer): void;
  /** Download do modo nativo retomado de uma sessão anterior. */
  onFileResume?(offer: FileOffer): void;
  onFileProgress?(sid: string, bytes: number): void;
  /** Recebido na memória (só sem `IncomingFileStore`). */
  onFileReceived?(sid: string, bytes: Uint8Array): void;
  /** Recebido e gravado no disco. */
  onFileSaved?(sid: string, path: string): void;
  onFileFailed?(sid: string, message: string): void;
  onFileMethod?(sid: string, method: TransferMethod): void;
  /** Linha de diagnóstico (vai para o fagulha.log): é por ela que se descobre onde o Spark parou. */
  onTransferLog?(line: string): void;
}

/** Arquivo a enviar, com os avisos para a tela. */
export interface OutgoingFile {
  id?: string;
  name: string;
  mime: string;
  source: FileSource;
  onProgress?: (sent: number) => void;
  onMethod?: (method: TransferMethod) => void;
  /** Pergunta antes do caminho lento com arquivo grande. `false` cancela. */
  confirmSlowPath?: () => Promise<boolean>;
  signal?: AbortSignal;
}

/** Sem resposta do usuário nesse tempo, a oferta é recusada (o remetente não fica esperando para sempre). */
const OFFER_TIMEOUT_MS = 2 * 60_000;

/**
 * Quanto o envio espera o outro lado aceitar. O Spark só responde à oferta quando a pessoa
 * clica em Aceitar (ele mesmo espera 30 min); o padrão de 30 s do xmpp.js desistia antes.
 */
export const OFFER_REQUEST_TIMEOUT_MS = 15 * 60_000;

const PROXY_TIMEOUT_MS = 10_000;

/**
 * Depois do aceite, quanto esperar o SOCKS5 ou o IBB abrir. O Smack manda os streamhosts em poucos
 * segundos; se o SOCKS5 falhou do lado dele, o Spark não tenta o IBB e nada mais chega.
 */
const STREAM_OPEN_TIMEOUT_MS = 30_000;
const NOT_ARRIVED = "O arquivo não chegou. Peça para enviar de novo.";

const describeHosts = (hosts: readonly Streamhost[]) =>
  hosts.map((h) => `${h.host}:${h.port} (${h.jid})`).join(", ");

const stanzaError = (type: string, condition: string) =>
  xml("error", { type }, xml(condition, { xmlns: NS.STANZAS }));

const IBB_ERRORS: Record<Exclude<IbbResult, "ok">, Element> = {
  "not-acceptable": stanzaError("cancel", "not-acceptable"),
  "item-not-found": stanzaError("cancel", "item-not-found"),
  "unexpected-request": stanzaError("cancel", "unexpected-request"),
};

const toIqReply = (result: IbbResult): Element | true =>
  result === "ok" ? true : IBB_ERRORS[result];

const withPath = (source: FileSource): source is FileSource & { path: string } => !!source.path;

/** Rejeita assim que o envio for cancelado (a oferta pode ficar minutos esperando o aceite). */
const abortable = <T>(promise: Promise<T>, signal?: AbortSignal) =>
  new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new TransferCancelledError());
    if (signal?.aborted) return onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal?.removeEventListener("abort", onAbort));
  });

/** Depois de um destes não adianta tentar o próximo método. */
const isFinal = (error: unknown, signal?: AbortSignal) =>
  !!signal?.aborted ||
  error instanceof TransferCancelledError ||
  error instanceof StreamBrokenError;

export const createFileTransfers = ({
  connection,
  sink,
  resourcesOf,
  newId,
  native,
  store,
  streamOpenTimeoutMs = STREAM_OPEN_TIMEOUT_MS,
}: {
  connection: FileTransferConnection;
  sink: FileTransferSink;
  resourcesOf: (jid: string) => readonly string[];
  newId: () => string;
  /** Rust. Sem ele, só IBB (como nos testes antigos e no navegador). */
  native?: TransferNative;
  store?: IncomingFileStore;
  streamOpenTimeoutMs?: number;
}) => {
  const rust = native ?? UNAVAILABLE_NATIVE;
  const hasNative = !!native;
  const me = () => connection.fullJid ?? "";
  const decisions = new Map<string, (accept: boolean) => void>();
  const offers = new Map<string, FileOffer>();
  /** Ofertas SI aceitas que ainda podem abrir SOCKS5 ou IBB. */
  const acceptedSi = new Map<string, FileOffer>();
  /** SOCKS5 recebendo agora. */
  const streaming = new Set<string>();
  /** SI que chega depois de um `unreachable` do modo nativo: já foi aceito, não pergunta de novo. */
  const preAccepted = new Map<string, string>();

  const memoryReceiver = createIbbReceiver({
    onComplete: (sid, bytes) => sink.onFileReceived?.(sid, bytes),
    onProgress: (sid, bytes) => sink.onFileProgress?.(sid, bytes),
  });
  const fileReceiver = store
    ? createIbbFileReceiver({
        store,
        onProgress: (sid, bytes) => sink.onFileProgress?.(sid, bytes),
        onComplete: (sid, path) => sink.onFileSaved?.(sid, path),
        onFailed: (sid, message) => sink.onFileFailed?.(sid, message),
      })
    : undefined;
  const ibbReceiver = fileReceiver ?? memoryReceiver;
  const log = (sid: string, text: string) => sink.onTransferLog?.(`${sid}: ${text}`);

  /** Aceito e nada abriu no prazo: falha na tela em vez de 0% para sempre. */
  const openDeadlines = new Map<string, ReturnType<typeof setTimeout>>();
  const expireAccepted = (sid: string) => {
    openDeadlines.delete(sid);
    if (!acceptedSi.delete(sid)) return;
    ibbReceiver.cancel(sid);
    log(sid, `nada abriu em ${streamOpenTimeoutMs} ms depois do aceite`);
    sink.onFileFailed?.(sid, NOT_ARRIVED);
  };
  const watchStreamOpen = (sid: string) =>
    openDeadlines.set(
      sid,
      setTimeout(() => expireAccepted(sid), streamOpenTimeoutMs),
    );
  const markStreamOpened = (sid: string) => {
    clearTimeout(openDeadlines.get(sid));
    openDeadlines.delete(sid);
  };

  const waitDecision = (sid: string) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), OFFER_TIMEOUT_MS);
      decisions.set(sid, (accept) => {
        clearTimeout(timer);
        decisions.delete(sid);
        resolve(accept);
      });
    });

  const natives = createNativeOffers({
    connection,
    native: rust,
    sink,
    newId,
    waitDecision,
    allowSiFallback: (sid, from) => void preAccepted.set(sid, from),
  });

  let proxyLookup: Promise<Streamhost | undefined> | undefined;
  /** Proxy SOCKS5 do Openfire (`proxy.<domínio>`), perguntado uma vez por sessão. */
  const proxyOf = () => {
    const domain = me().split("@")[1]?.split("/")[0];
    proxyLookup ??= domain
      ? connection
          .request(buildProxyInfoQuery(`proxy.${domain}`), PROXY_TIMEOUT_MS)
          .then(parseProxyStreamhost)
          .catch(() => undefined)
      : Promise.resolve(undefined);
    return proxyLookup;
  };

  /** Registra quem espera a decisão ANTES de avisar: o aceite automático responde de dentro do aviso. */
  const decide = async (offer: FileOffer) => {
    if (preAccepted.get(offer.sid) === offer.from) return true;
    const decision = waitDecision(offer.sid);
    sink.onFileOffer?.(offer);
    return decision;
  };

  const onOffer: IqSetHandler = async (iq) => {
    const offer = parseSiOffer(iq);
    if (!offer) return stanzaError("modify", "bad-request");
    // Sem Rust não há socket: só o IBB.
    const offered = parseSiOfferMethods(iq);
    log(
      offer.sid,
      `oferta de ${offer.from}, ${offer.name} (${formatBytes(offer.size)}), métodos ${offered.join(" ")}`,
    );
    const fromFagulha = preAccepted.get(offer.sid) === offer.from;
    const methods = chooseAcceptMethods(offered, { fromFagulha }).filter(
      (m) => hasNative || m === IBB_NS,
    );
    if (methods.length === 0) return stanzaError("cancel", "not-acceptable");
    const { supportsIbb: _ibb, ...data } = offer;
    offers.set(offer.sid, data);
    const accepted = await decide(data);
    preAccepted.delete(offer.sid);
    if (!accepted) {
      log(offer.sid, "recusada");
      return stanzaError("cancel", "forbidden");
    }
    ibbReceiver.expect({ sid: data.sid, from: data.from, size: data.size, name: data.name });
    acceptedSi.set(data.sid, data);
    watchStreamOpen(data.sid);
    log(offer.sid, `aceita com ${methods.join(" ")}`);
    return buildSiAccept(methods);
  };

  const onBytestreams: IqSetHandler = async (iq) => {
    const request = parseStreamhostsQuery(iq);
    if (!request) return stanzaError("modify", "bad-request");
    const offer = acceptedSi.get(request.sid);
    if (!offer || offer.from !== request.from) return stanzaError("cancel", "not-acceptable");
    const hash = await computeDstAddr({ sid: offer.sid, initiator: offer.from, target: me() });
    const index = await rust
      .connect({ id: offer.sid, hosts: request.streamhosts, hash })
      .catch(() => undefined);
    const host = index === undefined ? undefined : request.streamhosts[index];
    // Nenhum respondeu: erro, e o remetente ainda pode tentar o IBB (a oferta continua aceita).
    if (!host) {
      log(offer.sid, `streamhosts ${describeHosts(request.streamhosts)}: nenhum conectou`);
      return stanzaError("cancel", "item-not-found");
    }
    log(offer.sid, `SOCKS5 por ${describeHosts([host])}`);
    markStreamOpened(offer.sid);
    acceptedSi.delete(offer.sid);
    ibbReceiver.cancel(offer.sid);
    streaming.add(offer.sid);
    sink.onFileMethod?.(offer.sid, host.jid === offer.from ? "direct" : "proxy");
    void rust
      .receive({
        id: offer.sid,
        name: offer.name,
        size: offer.size,
        onProgress: (bytes) => sink.onFileProgress?.(offer.sid, bytes),
      })
      .then((path) => sink.onFileSaved?.(offer.sid, path))
      .catch((error: Error) => {
        log(offer.sid, `SOCKS5 falhou: ${error.message}`);
        if (streaming.has(offer.sid))
          sink.onFileFailed?.(offer.sid, error.message || "A transferência foi interrompida.");
      })
      .finally(() => streaming.delete(offer.sid));
    return buildStreamhostUsed({ sid: offer.sid, jid: host.jid });
  };

  const onIbb: IqSetHandler = async (iq) => {
    const packet = parseIbb(iq);
    if (!packet) return stanzaError("modify", "bad-request");
    const result = ibbReceiver.handle(packet);
    if (packet.kind === "open" && result === "ok") {
      log(packet.sid, "IBB aberto");
      markStreamOpened(packet.sid);
      acceptedSi.delete(packet.sid);
      sink.onFileMethod?.(packet.sid, "ibb");
    }
    return toIqReply(result);
  };

  connection.onIqSet?.(SI_NS, "si", onOffer);
  connection.onIqSet?.(BYTESTREAMS_NS, "query", onBytestreams);
  ["open", "data", "close"].forEach((name) => connection.onIqSet?.(IBB_NS, name, onIbb));

  const respondToOffer = (sid: string, accept: boolean) => decisions.get(sid)?.(accept);

  const offerTo = async (to: string, sid: string, file: OutgoingFile) => {
    const reply = await abortable(
      connection.request(
        buildSiOffer({
          id: newId(),
          to,
          sid,
          name: file.name,
          mime: file.mime,
          size: file.source.size,
          methods: planSendMethods([BYTESTREAMS_NS, IBB_NS], {
            hasPath: hasNative && withPath(file.source),
          }),
        }),
        OFFER_REQUEST_TIMEOUT_MS,
      ),
      file.signal,
    );
    const methods = planSendMethods(parseSiAcceptedMethods(reply), {
      hasPath: hasNative && withPath(file.source),
    });
    if (methods.length === 0) throw new FileDeclinedError();
    return { to, methods };
  };

  /** Tenta cada recurso conectado; o primeiro que aceitar recebe. */
  const negotiate = async (targets: readonly string[], sid: string, file: OutgoingFile) => {
    let lastError: unknown = new FileDeclinedError();
    for (const to of targets) {
      try {
        return await offerTo(to, sid, file);
      } catch (error) {
        if (file.signal?.aborted) throw new TransferCancelledError();
        lastError = error;
      }
    }
    throw lastError;
  };

  type Sender = (to: string, sid: string, file: OutgoingFile) => Promise<TransferMethod>;

  const SENDERS: Record<string, Sender> = {
    [BYTESTREAMS_NS]: (to, sid, file) => {
      if (!withPath(file.source)) throw new FileDeclinedError();
      const onAbort = () => void rust.cancel(sid);
      file.signal?.addEventListener("abort", onAbort, { once: true });
      return sendViaBytestreams(
        { request: connection.request, native: rust, me: me(), proxy: proxyOf },
        {
          to,
          sid,
          source: file.source,
          ...(file.onProgress ? { onProgress: file.onProgress } : {}),
          ...(file.onMethod ? { onMethod: file.onMethod } : {}),
        },
      ).finally(() => file.signal?.removeEventListener("abort", onAbort));
    },
    [IBB_NS]: async (to, sid, file) => {
      const slow = isSlowPathTooLarge({ size: file.source.size }) && file.confirmSlowPath;
      if (slow && !(await slow())) throw new TransferCancelledError();
      file.onMethod?.("ibb");
      await sendViaIbb(connection, {
        to,
        sid,
        source: file.source,
        ...(file.onProgress ? { onProgress: file.onProgress } : {}),
        ...(file.signal ? { signal: file.signal } : {}),
      });
      return "ibb";
    },
  };

  /** Os métodos aceitos, em ordem; erro antes do primeiro byte passa para o próximo. */
  const runMethods = async (
    to: string,
    sid: string,
    methods: readonly string[],
    file: OutgoingFile,
  ) => {
    let lastError: unknown = new FileDeclinedError();
    for (const method of methods) {
      try {
        return await (SENDERS[method] as Sender)(to, sid, file);
      } catch (error) {
        if (isFinal(error, file.signal)) throw abortedOr(error, file.signal);
        lastError = error;
      }
    }
    throw lastError;
  };

  const abortedOr = (error: unknown, signal?: AbortSignal) =>
    signal?.aborted ? new TransferCancelledError() : error;

  const sendViaSi = async (targets: readonly string[], file: OutgoingFile) => {
    const sid = file.id ?? newId();
    const { to, methods } = await negotiate(targets, sid, file);
    const method = await runMethods(to, sid, methods, file);
    return { sid, to, method };
  };

  /** Um arquivo. `bytes` continua aceito (memória); o app manda `source` (disco). */
  const sendFile = async ({
    conversationId,
    bytes,
    source,
    ...file
  }: Omit<OutgoingFile, "source"> & {
    conversationId: string;
    bytes?: Uint8Array;
    source?: FileSource;
  }) => {
    const targets = resourcesOf(conversationId);
    if (targets.length === 0) throw new RecipientOfflineError();
    const resolved = source ?? {
      size: bytes?.length ?? 0,
      read: async (offset: number, length: number) =>
        (bytes ?? new Uint8Array()).subarray(offset, offset + length),
    };
    return sendViaSi(targets, { ...file, source: resolved });
  };

  /** Primeiro recurso do contato que fala o modo nativo (só com Rust e todos os arquivos no disco). */
  const nativeTarget = async (targets: readonly string[], files: readonly OutgoingFile[]) => {
    if (!hasNative || !files.every((f) => withPath(f.source))) return undefined;
    for (const to of targets) if (await natives.supports(to)) return to;
    return undefined;
  };

  /**
   * Vários arquivos de uma vez: uma oferta só no modo nativo, senão um SI por arquivo. Devolve uma
   * promessa por arquivo, na mesma ordem.
   */
  const sendFiles = async ({
    conversationId,
    files,
  }: {
    conversationId: string;
    files: OutgoingFile[];
  }): Promise<Array<Promise<{ method: TransferMethod }>>> => {
    const targets = resourcesOf(conversationId);
    if (targets.length === 0) return files.map(() => Promise.reject(new RecipientOfflineError()));
    const withIds = files.map((f) => ({ ...f, id: f.id ?? newId() }));
    const viaSi = (to: readonly string[]) => (f: OutgoingFile) => sendViaSi(to, f);
    const to = await nativeTarget(targets, withIds);
    if (!to) return withIds.map(viaSi(targets));
    const results = await natives.send(
      to,
      withIds.map((f) => ({ ...f, source: f.source as FileSource & { path: string } })),
    );
    // Sem rede local entre os dois: cada arquivo vai pelo SI (proxy e IBB), com o mesmo id.
    return results.map((result, i) =>
      result
        .then(() => ({ method: "native" as const }))
        .catch((error: unknown) => {
          const file = withIds[i] as OutgoingFile;
          if (error instanceof NativeUnreachableError) return viaSi([to])(file);
          throw error;
        }),
    );
  };

  /** Cancelar daqui algo que estou recebendo. O outro lado é avisado quando o protocolo deixa. */
  const cancelTransfer = async (sid: string) => {
    decisions.get(sid)?.(false);
    acceptedSi.delete(sid);
    if (natives.cancelIncoming(sid)) return;
    if (streaming.delete(sid)) return void (await rust.cancel(sid));
    const peer = fileReceiver?.peerOf(sid);
    const wasOpen = ibbReceiver.cancel(sid);
    if (peer && wasOpen)
      await connection.request(buildIbbClose({ to: peer, sid })).catch(() => undefined);
  };

  return {
    sendFile,
    sendFiles,
    respondToOffer,
    cancelTransfer,
    resumeDownloads: natives.resumePending,
    offerOf: (sid: string) => offers.get(sid),
  };
};
