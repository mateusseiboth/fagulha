/**
 * Modo nativo Fagulha ↔ Fagulha (`urn:fagulha:transfer:0`, ver `@core/xmpp/stanzas/fagulhaTransfer`).
 *
 * Quem envia: o Rust serve os arquivos por HTTP (porta aleatória, token de uso único) e a oferta vai
 * por XMPP com as URLs de cada IP local. Quem recebe testa as URLs ANTES de responder: se nenhuma
 * conectar, responde `unreachable` e quem envia cai para o SI (SOCKS5 pelo proxy e IBB), com o
 * mesmo id de cada arquivo, que quem recebe aceita sem perguntar de novo.
 * Depois do aceite, quem recebe baixa (pedaços paralelos, retomada, sha256 no fim) e avisa
 * `done`/`failed`; qualquer lado pode avisar `cancel`. O servidor fecha quando todos terminam.
 */
import { xml, type Element } from "@xmpp/xml";
import { FileDeclinedError, TransferCancelledError } from "@core/transfer/transferErrors";
import { buildNativeUrls, orderDirectAddresses } from "@core/transfer/streamMethods";
import type { FileSource, PendingDownload, TransferNative } from "@core/transfer/transferNative";
import type { FileOffer } from "@core/xmpp/stanzas/fileTransfer";
import {
  buildNativeAccepted,
  buildNativeNotice,
  buildNativeOffer,
  buildNativeUnreachable,
  FAGULHA_TRANSFER_NS,
  NATIVE_NOTICE_KINDS,
  parseNativeNotice,
  parseNativeOffer,
  parseNativeReply,
  type NativeNoticeKind,
} from "@core/xmpp/stanzas/fagulhaTransfer";
import { NS } from "@core/xmpp/namespaces";
import type { IqSetHandler } from "@core/transfer/fileTransfers";

/** O mesmo tempo da oferta SI: a pessoa pode demorar para aceitar. */
const OFFER_REQUEST_TIMEOUT_MS = 15 * 60_000;
const DISCO_TIMEOUT_MS = 5000;

export interface NativeOutgoingFile {
  id: string;
  name: string;
  mime: string;
  source: FileSource & { path: string };
  onProgress?: (sent: number) => void;
  onMethod?: (method: "native") => void;
  signal?: AbortSignal;
}

export interface NativeSink {
  onFileOffer?(offer: FileOffer): void;
  onFileResume?(offer: FileOffer): void;
  onFileProgress?(sid: string, bytes: number): void;
  onFileSaved?(sid: string, path: string): void;
  onFileFailed?(sid: string, message: string): void;
  onFileMethod?(sid: string, method: "native"): void;
}

export interface NativeConnection {
  request(element: Element, timeoutMs?: number): Promise<Element>;
  onIqSet?(ns: string, name: string, handler: IqSetHandler): void;
}

/** O outro lado não alcança nenhuma URL: quem chama cai para o SI. */
export class NativeUnreachableError extends Error {
  constructor() {
    super("Sem conexão direta na rede local.");
    this.name = new.target.name;
  }
}

const NOTICE_MESSAGES: Record<Exclude<NativeNoticeKind, "done">, string> = {
  failed: "O contato não conseguiu receber o arquivo.",
  cancel: "O contato cancelou.",
};

const randomToken = () =>
  [...crypto.getRandomValues(new Uint8Array(32))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const forbidden = () => xml("error", { type: "cancel" }, xml("forbidden", { xmlns: NS.STANZAS }));

const badRequest = () =>
  xml("error", { type: "modify" }, xml("bad-request", { xmlns: NS.STANZAS }));

interface Waiting {
  to: string;
  resolve(): void;
  reject(error: Error): void;
}

export const createNativeOffers = ({
  connection,
  native,
  sink,
  newId,
  waitDecision,
  allowSiFallback,
}: {
  connection: NativeConnection;
  native: TransferNative;
  sink: NativeSink;
  newId: () => string;
  /** Mesma espera de decisão do SI (aceite automático ou clique). */
  waitDecision: (sid: string) => Promise<boolean>;
  /** O SI que vier depois de um `unreachable`, com o mesmo id, entra sem perguntar. */
  allowSiFallback: (sid: string, from: string) => void;
}) => {
  const outgoing = new Map<string, Waiting>();
  const incoming = new Map<string, { from: string; offerId: string }>();
  const discoCache = new Map<string, Promise<boolean>>();

  const notify = (to: string, kind: NativeNoticeKind, offerId: string, fileId: string) =>
    connection
      .request(buildNativeNotice({ to, kind, offerId, fileId }))
      .then(() => undefined)
      .catch(() => undefined);

  /** O recurso do outro lado fala o modo nativo? (disco#info, guardado por JID completo.) */
  const supports = (jid: string) => {
    const cached = discoCache.get(jid);
    if (cached) return cached;
    const check = connection
      .request(
        xml("iq", { type: "get", to: jid }, xml("query", { xmlns: NS.DISCO_INFO })),
        DISCO_TIMEOUT_MS,
      )
      .then((reply) =>
        (reply.getChild("query", NS.DISCO_INFO)?.getChildren("feature") ?? []).some(
          (f) => f.attrs.var === FAGULHA_TRANSFER_NS,
        ),
      )
      .catch(() => false);
    discoCache.set(jid, check);
    return check;
  };

  const waitFile = (key: string, to: string, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        outgoing.delete(key);
        reject(new TransferCancelledError());
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      outgoing.set(key, {
        to,
        resolve: () => (signal?.removeEventListener("abort", onAbort), resolve()),
        reject: (error) => (signal?.removeEventListener("abort", onAbort), reject(error)),
      });
    });

  /**
   * Envia a oferta e devolve uma promessa por arquivo. `NativeUnreachableError` em todas quando o
   * outro lado não alcança o servidor (quem chama cai para o SI).
   */
  const send = async (to: string, files: readonly NativeOutgoingFile[]) => {
    const offerId = newId();
    const token = randomToken();
    const byId = new Map(files.map((f) => [f.id, f]));
    const endpoint = await native.serve({
      offerId,
      token,
      files: files.map((f) => ({ id: f.id, path: f.source.path })),
      onProgress: (fileId, bytes) => byId.get(fileId)?.onProgress?.(bytes),
    });
    const urls = buildNativeUrls({
      port: endpoint.port,
      addresses: orderDirectAddresses(endpoint),
    });
    const stop = () => native.cancel(offerId).catch(() => undefined);
    const keyOf = (file: NativeOutgoingFile) => `${offerId}/${file.id}`;
    // Esperas registradas ANTES da oferta: numa rede rápida o `done` chega antes da resposta dela.
    const results = files.map((file) => waitFile(keyOf(file), to, file.signal));
    const rejectFile = (file: NativeOutgoingFile, error: Error) => {
      outgoing.get(keyOf(file))?.reject(error);
      outgoing.delete(keyOf(file));
    };
    const fail = (error: Error) => {
      files.forEach((file) => rejectFile(file, error));
      void stop();
      return results;
    };
    if (urls.length === 0) return fail(new NativeUnreachableError());

    const reply = await connection
      .request(
        buildNativeOffer({
          to,
          offer: {
            id: offerId,
            token,
            urls,
            files: files.map((f) => ({
              id: f.id,
              name: f.name,
              size: f.source.size,
              mime: f.mime,
            })),
          },
        }),
        OFFER_REQUEST_TIMEOUT_MS,
      )
      .catch((error: Error) => error);
    if (reply instanceof Error) return fail(reply);
    const parsed = parseNativeReply(reply);
    if (parsed.kind === "unreachable") return fail(new NativeUnreachableError());

    files.forEach((file) => {
      if (!parsed.files.includes(file.id)) return rejectFile(file, new FileDeclinedError());
      file.onMethod?.("native");
      file.signal?.addEventListener("abort", () => void notify(to, "cancel", offerId, file.id), {
        once: true,
      });
    });
    void Promise.allSettled(results).then(stop);
    return results;
  };

  const download = async (item: PendingDownload) => {
    incoming.set(item.id, { from: item.from, offerId: item.offerId });
    sink.onFileMethod?.(item.id, "native");
    try {
      const path = await native.download({
        ...item,
        onProgress: (bytes) => sink.onFileProgress?.(item.id, bytes),
      });
      sink.onFileSaved?.(item.id, path);
      await notify(item.from, "done", item.offerId, item.id);
    } catch (error) {
      // Cancelado daqui: o `cancel` já foi avisado e o cartão já mostra.
      if (!incoming.has(item.id)) return;
      sink.onFileFailed?.(item.id, (error as Error).message || "Falha ao receber o arquivo.");
      await notify(item.from, "failed", item.offerId, item.id);
    } finally {
      incoming.delete(item.id);
    }
  };

  const downloadAll = async (items: readonly PendingDownload[]) => {
    for (const item of items) await download(item);
  };

  const onOffer: IqSetHandler = async (iq) => {
    const offer = parseNativeOffer(iq);
    if (!offer) return badRequest();
    const decisions = offer.files.map((file) => {
      const decision = waitDecision(file.id);
      sink.onFileOffer?.({ from: offer.from, sid: file.id, ...file });
      return decision;
    });
    const flags = await Promise.all(decisions);
    const chosen = offer.files.filter((_f, i) => flags[i]);
    if (chosen.length === 0) return forbidden();
    const url = await native.probe({ urls: offer.urls, token: offer.token }).catch(() => undefined);
    if (!url) {
      chosen.forEach((f) => allowSiFallback(f.id, offer.from));
      return buildNativeUnreachable();
    }
    void downloadAll(
      chosen.map((f) => ({
        id: f.id,
        offerId: offer.id,
        from: offer.from,
        name: f.name,
        size: f.size,
        mime: f.mime,
        url,
        token: offer.token,
      })),
    );
    return buildNativeAccepted({ url, files: chosen.map((f) => f.id) });
  };

  const NOTICE_HANDLERS: Record<
    NativeNoticeKind,
    (n: { from: string; key: string; fileId: string }) => void
  > = {
    done: ({ key }) => {
      outgoing.get(key)?.resolve();
      outgoing.delete(key);
    },
    failed: ({ key }) => {
      outgoing.get(key)?.reject(new Error(NOTICE_MESSAGES.failed));
      outgoing.delete(key);
    },
    cancel: ({ key, fileId }) => {
      outgoing.get(key)?.reject(new Error(NOTICE_MESSAGES.cancel));
      outgoing.delete(key);
      if (!incoming.has(fileId)) return;
      incoming.delete(fileId);
      void native.cancel(fileId);
      sink.onFileFailed?.(fileId, "O contato cancelou o envio.");
    },
  };

  const onNotice: IqSetHandler = async (iq) => {
    const notice = parseNativeNotice(iq);
    if (!notice) return badRequest();
    NOTICE_HANDLERS[notice.kind]({
      from: notice.from,
      key: `${notice.offerId}/${notice.fileId}`,
      fileId: notice.fileId,
    });
    return true;
  };

  connection.onIqSet?.(FAGULHA_TRANSFER_NS, "offer", onOffer);
  NATIVE_NOTICE_KINDS.forEach((kind) => connection.onIqSet?.(FAGULHA_TRANSFER_NS, kind, onNotice));

  /** Cancelar daqui um download do modo nativo. Devolve `false` se não era dele. */
  const cancelIncoming = (id: string) => {
    const active = incoming.get(id);
    if (!active) return false;
    incoming.delete(id);
    void native.cancel(id);
    void notify(active.from, "cancel", active.offerId, id);
    return true;
  };

  /** Downloads que ficaram pela metade de uma sessão anterior voltam de onde pararam. */
  const resumePending = async () => {
    // Reconexão também passa aqui: o que já está baixando não começa de novo.
    const pending = (await native.pendingDownloads().catch(() => [])).filter(
      (p) => !incoming.has(p.id),
    );
    pending.forEach((p) =>
      sink.onFileResume?.({ from: p.from, sid: p.id, name: p.name, size: p.size, mime: p.mime }),
    );
    await downloadAll(pending);
  };

  return { supports, send, cancelIncoming, resumePending };
};
