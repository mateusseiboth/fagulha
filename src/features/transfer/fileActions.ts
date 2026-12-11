/**
 * Ações de arquivo: enviar (vira mensagem na conversa + transferência), responder oferta,
 * cancelar, confirmar o caminho lento e tratar o que chega. A store guarda o estado; a sessão
 * faz o protocolo; o Rust lê, grava e abre os sockets.
 */
import type { FileContent } from "@core/chat/chatContent";
import type { OutgoingFile } from "@core/transfer/fileTransfers";
import { createProgressThrottle } from "@core/transfer/progressThrottle";
import type { TransferMethod } from "@core/transfer/streamMethods";
import { shouldAutoAccept, whereToKeepSent } from "@core/transfer/transferPolicy";
import { createRateMeter } from "@core/transfer/transferRate";
import { bareJid } from "@core/xmpp/jid";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import type { FileOffer } from "@core/xmpp/stanzas/fileTransfer";
import { platform } from "@lib/platform";
import { transferBridge } from "@lib/transferNative";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { isImageMime, toBlobUrl, useTransferStore } from "@stores/useTransferStore";
import { getSession } from "@features/xmpp/xmppRuntime";
import { saveFileRecord, type FileRecord } from "@features/transfer/fileHistory";

const transfers = () => useTransferStore.getState();

/** Envio em andamento: cancelar aborta por aqui. */
const controllers = new Map<string, AbortController>();
/** Envio esperando a pessoa decidir sobre o caminho lento. */
const confirmations = new Map<string, (ok: boolean) => void>();
const progressReporters = new Map<string, (bytes: number) => void>();

const fileMessage = (
  sid: string,
  peer: string,
  direction: "in" | "out",
  file: Omit<FileContent, "kind" | "transferId">,
): ChatMessage => ({
  id: sid,
  conversationId: bareJid(peer),
  from: direction === "in" ? peer : (useAccountStore.getState().me ?? ""),
  direction,
  type: "chat",
  timestamp: Date.now(),
  content: { kind: "file", transferId: sid, ...file },
  encrypted: false,
});

const isOpen = (id: string) => {
  const status = transfers().transfers[id]?.status;
  return status !== "cancelled" && status !== "done";
};

/** Progresso com velocidade e tempo restante, no máximo a cada 100 ms. */
const reporterOf = (id: string) => {
  const existing = progressReporters.get(id);
  if (existing) return existing;
  const total = transfers().transfers[id]?.size ?? 0;
  const meter = createRateMeter({ total });
  const reporter = createProgressThrottle({
    total,
    publish: (bytes) => {
      if (!isOpen(id)) return;
      const rate = meter(bytes);
      transfers().update(id, {
        status: "transferring",
        progress: bytes,
        speed: rate.bytesPerSecond,
        ...(rate.etaSeconds === undefined ? {} : { eta: rate.etaSeconds }),
      });
    },
  });
  progressReporters.set(id, reporter);
  return reporter;
};

const settle = (id: string) => {
  controllers.delete(id);
  confirmations.delete(id);
  progressReporters.delete(id);
};

const previewUrlOf = (item: OutgoingItem, path: string | undefined) => {
  if (!isImageMime(item.mime)) return undefined;
  if (item.file) return URL.createObjectURL(item.file);
  return path ? platform.fileUrl(path) : undefined;
};

export interface OutgoingItem {
  name: string;
  size: number;
  mime: string;
  path?: string;
  file?: File;
}

/** Onde fica o que eu envio: o próprio original, ou um arquivo novo quando foi colado. */
const SENT_LOCATION: Record<
  ReturnType<typeof whereToKeepSent>,
  (item: OutgoingItem & { name: string }) => Promise<string>
> = {
  original: async (item) => item.path ?? "",
  copy: async (item) =>
    platform.saveDownload(
      item.name,
      new Uint8Array((await item.file?.arrayBuffer()) ?? new ArrayBuffer(0)),
      { sent: true },
    ),
};

const askSlowPath = (id: string) =>
  new Promise<boolean>((resolve) => {
    transfers().update(id, { status: "confirm" });
    confirmations.set(id, (ok) => {
      confirmations.delete(id);
      if (ok) transfers().update(id, { status: "transferring" });
      resolve(ok);
    });
  });

const defaultName = () =>
  `imagem-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.png`;

/** Cartão e mensagem na hora; o colado vira arquivo em Enviados e ganha caminho. */
const prepare = async (conversationId: string, item: OutgoingItem) => {
  const id = crypto.randomUUID();
  const name = item.name || defaultName();
  transfers().add({
    id,
    direction: "out",
    peer: conversationId,
    name,
    size: item.size,
    mime: item.mime,
    status: "waiting",
    progress: 0,
  });
  useChatStore
    .getState()
    .addMessages([
      fileMessage(id, conversationId, "out", { name, size: item.size, mime: item.mime }),
    ]);
  const path = await SENT_LOCATION[whereToKeepSent(item)]({ ...item, name });
  const url = previewUrlOf(item, path);
  transfers().update(id, { path, ...(url ? { url } : {}) });
  const controller = new AbortController();
  controllers.set(id, controller);
  const outgoing: OutgoingFile = {
    id,
    name,
    mime: item.mime,
    source: transferBridge.sourceOf({ ...item, path }),
    onProgress: reporterOf(id),
    onMethod: (method: TransferMethod) => transfers().update(id, { method }),
    confirmSlowPath: () => askSlowPath(id),
    signal: controller.signal,
  };
  return { id, name, path, item, outgoing };
};

const recordSent = (conversationId: string, sent: Awaited<ReturnType<typeof prepare>>) =>
  saveFileRecord({
    id: sent.id,
    conversationId,
    direction: "out",
    from: useAccountStore.getState().me ?? "",
    name: sent.name,
    size: sent.item.size,
    mime: sent.item.mime,
    path: sent.path,
    timestamp: Date.now(),
  });

const markFailed = (id: string, error: unknown) => {
  settle(id);
  if (!isOpen(id)) return;
  transfers().update(id, { status: "failed", error: (error as Error).message });
};

export const sendFiles = async (conversationId: string, items: ReadonlyArray<OutgoingItem>) => {
  const prepared = await Promise.all(items.map((item) => prepare(conversationId, item)));
  const session = getSession();
  if (!session) {
    prepared.forEach((p) => markFailed(p.id, new Error("Sem conexão. O arquivo não foi enviado.")));
    return;
  }
  const results = await session.sendFiles({
    conversationId,
    files: prepared.map((p) => p.outgoing),
  });
  await Promise.all(
    results.map((result, i) => {
      const sent = prepared[i] as Awaited<ReturnType<typeof prepare>>;
      return result
        .then(async () => {
          settle(sent.id);
          transfers().update(sent.id, { status: "done", progress: sent.item.size });
          await recordSent(conversationId, sent);
        })
        .catch((error: unknown) => markFailed(sent.id, error));
    }),
  );
};

/** Caminho lento com arquivo grande: a pessoa decide no cartão. */
export const confirmSlowPath = (id: string, ok: boolean) => confirmations.get(id)?.(ok);

/** Quem envia aborta o próprio envio; quem recebe pede à sessão (que avisa o outro lado). */
const CANCEL_BY_DIRECTION: Record<"in" | "out", (id: string) => void> = {
  out: (id) => {
    confirmations.get(id)?.(false);
    controllers.get(id)?.abort();
  },
  in: (id) => void getSession()?.cancelTransfer(id),
};

export const cancelTransfer = (id: string) => {
  const transfer = transfers().transfers[id];
  if (!transfer) return;
  CANCEL_BY_DIRECTION[transfer.direction](id);
  settle(id);
  transfers().update(id, { status: "cancelled" });
};

export const respondToOffer = (sid: string, accept: boolean) => {
  transfers().update(sid, { status: accept ? "transferring" : "declined" });
  getSession()?.respondToOffer(sid, accept);
};

const addIncoming = (offer: FileOffer, status: "offered" | "transferring") => {
  transfers().add({
    id: offer.sid,
    direction: "in",
    peer: offer.from,
    name: offer.name,
    size: offer.size,
    mime: offer.mime,
    status,
    progress: 0,
  });
  useChatStore.getState().addMessages([
    fileMessage(offer.sid, offer.from, "in", {
      name: offer.name,
      size: offer.size,
      mime: offer.mime,
    }),
  ]);
};

export const onFileOffer = (offer: FileOffer) => {
  addIncoming(offer, "offered");
  respondToOffer(offer.sid, shouldAutoAccept({ size: offer.size }));
};

/** Download do modo nativo que voltou de onde parou (o app tinha fechado no meio). */
export const onFileResume = (offer: FileOffer) => addIncoming(offer, "transferring");

export const onFileProgress = (sid: string, received: number) => reporterOf(sid)(received);

export const onFileMethod = (sid: string, method: TransferMethod) =>
  transfers().update(sid, { method });

export const onFileFailed = (sid: string, message: string) => markFailed(sid, new Error(message));

const recordReceived = (sid: string, path: string) => {
  const transfer = transfers().transfers[sid];
  if (!transfer) return;
  return saveFileRecord({
    id: sid,
    conversationId: bareJid(transfer.peer),
    direction: "in",
    from: transfer.peer,
    name: transfer.name,
    size: transfer.size,
    mime: transfer.mime,
    path,
    timestamp: Date.now(),
  });
};

/** Gravado no disco pelo Rust (SOCKS5, modo nativo ou IBB aos pedaços). */
export const onFileSaved = async (sid: string, path: string) => {
  const transfer = transfers().transfers[sid];
  if (!transfer) return;
  settle(sid);
  transfers().update(sid, {
    status: "done",
    progress: transfer.size,
    path,
    ...(isImageMime(transfer.mime) ? { url: platform.fileUrl(path) } : {}),
  });
  await recordReceived(sid, path);
};

/** Sem Rust (navegador): o IBB juntou na memória e o navegador baixa. */
export const onFileReceived = async (sid: string, bytes: Uint8Array) => {
  const transfer = transfers().transfers[sid];
  if (!transfer) return;
  const copy = new Uint8Array(bytes);
  transfers().update(sid, {
    progress: copy.length,
    ...(isImageMime(transfer.mime) ? { url: toBlobUrl(copy, transfer.mime) } : {}),
  });
  try {
    const path = await platform.saveDownload(transfer.name, copy);
    settle(sid);
    transfers().update(sid, { status: "done", path });
    await recordReceived(sid, path);
  } catch (error) {
    markFailed(sid, error);
  }
};

/** Arquivos de sessões anteriores voltam para a conversa e para a galeria. */
export const restoreFileRecords = (records: readonly FileRecord[]) => {
  records
    .filter((r) => !transfers().transfers[r.id])
    .forEach((r) =>
      transfers().add({
        id: r.id,
        direction: r.direction,
        peer: r.from,
        name: r.name,
        size: r.size,
        mime: r.mime,
        status: "done",
        progress: r.size,
        path: r.path,
        ...(isImageMime(r.mime) ? { url: platform.fileUrl(r.path) } : {}),
      }),
    );
  useChatStore.getState().addMessages(
    records.map((r) => ({
      ...fileMessage(r.id, r.from, r.direction, { name: r.name, size: r.size, mime: r.mime }),
      conversationId: r.conversationId,
      timestamp: r.timestamp,
    })),
    { fromHistory: true },
  );
};
