/**
 * Ações de arquivo: enviar (vira mensagem na conversa + transferência), responder oferta e
 * tratar o que chega. A store guarda o estado; a sessão faz o protocolo.
 */
import type { FileContent } from "@core/chat/chatContent";
import { createProgressThrottle } from "@core/transfer/progressThrottle";
import { shouldAutoAccept, whereToKeepSent } from "@core/transfer/transferPolicy";
import { bareJid } from "@core/xmpp/jid";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import type { FileOffer } from "@core/xmpp/stanzas/fileTransfer";
import { platform } from "@lib/platform";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { isImageMime, toBlobUrl, useTransferStore } from "@stores/useTransferStore";
import { getSession } from "@features/xmpp/xmppRuntime";
import { saveFileRecord, type FileRecord } from "@features/transfer/fileHistory";

const transfers = () => useTransferStore.getState();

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

/** Onde fica o que eu enviei: o próprio original, ou um arquivo novo quando foi colado. */
const SENT_LOCATION: Record<
  ReturnType<typeof whereToKeepSent>,
  (item: { name: string; bytes: Uint8Array<ArrayBuffer>; path?: string }) => Promise<string>
> = {
  original: async (item) => item.path ?? "",
  copy: (item) => platform.saveDownload(item.name, item.bytes, { sent: true }),
};

const recordSent = async (
  id: string,
  conversationId: string,
  item: { name: string; mime: string; bytes: Uint8Array<ArrayBuffer>; path?: string },
) => {
  const path = await SENT_LOCATION[whereToKeepSent(item)](item);
  transfers().update(id, { path });
  await saveFileRecord({
    id,
    conversationId,
    direction: "out",
    from: useAccountStore.getState().me ?? "",
    name: item.name,
    size: item.bytes.length,
    mime: item.mime,
    path,
    timestamp: Date.now(),
  });
};

const sendOne = async (conversationId: string, { file, path }: { file: File; path?: string }) => {
  const session = getSession();
  const localId = crypto.randomUUID();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = file.type || "application/octet-stream";
  const name =
    file.name || `imagem-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.png`;

  transfers().add({
    id: localId,
    direction: "out",
    peer: conversationId,
    name,
    size: bytes.length,
    mime,
    status: "waiting",
    progress: 0,
    ...(isImageMime(mime) ? { url: toBlobUrl(bytes, mime) } : {}),
  });
  useChatStore
    .getState()
    .addMessages([fileMessage(localId, conversationId, "out", { name, size: bytes.length, mime })]);

  try {
    if (!session) throw new Error("Sem conexão. O arquivo não foi enviado.");
    await session.sendFile({
      conversationId,
      name,
      mime,
      bytes,
      onProgress: createProgressThrottle({
        total: bytes.length,
        publish: (sent) => transfers().update(localId, { status: "transferring", progress: sent }),
      }),
    });
    transfers().update(localId, { status: "done", progress: bytes.length });
    await recordSent(localId, conversationId, { name, mime, bytes, ...(path ? { path } : {}) });
  } catch (error) {
    transfers().update(localId, { status: "failed", error: (error as Error).message });
  }
};

export const sendFiles = (
  conversationId: string,
  items: ReadonlyArray<{ file: File; path?: string }>,
) => Promise.all(items.map((item) => sendOne(conversationId, item)));

export const respondToOffer = (sid: string, accept: boolean) => {
  transfers().update(sid, { status: accept ? "transferring" : "declined" });
  getSession()?.respondToOffer(sid, accept);
};

export const onFileOffer = (offer: FileOffer) => {
  transfers().add({
    id: offer.sid,
    direction: "in",
    peer: offer.from,
    name: offer.name,
    size: offer.size,
    mime: offer.mime,
    status: "offered",
    progress: 0,
  });
  useChatStore.getState().addMessages([
    fileMessage(offer.sid, offer.from, "in", {
      name: offer.name,
      size: offer.size,
      mime: offer.mime,
    }),
  ]);
  respondToOffer(offer.sid, shouldAutoAccept({ size: offer.size }));
};

const incomingThrottles = new Map<string, (value: number) => void>();

/** Um limitador por transferência recebida: o IBB avisa a cada bloco. */
export const onFileProgress = (sid: string, received: number) => {
  const throttle =
    incomingThrottles.get(sid) ??
    createProgressThrottle({
      total: transfers().transfers[sid]?.size ?? received,
      publish: (value) => transfers().update(sid, { status: "transferring", progress: value }),
    });
  incomingThrottles.set(sid, throttle);
  throttle(received);
};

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
    transfers().update(sid, { status: "done", path });
    await saveFileRecord({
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
  } catch (error) {
    transfers().update(sid, { status: "failed", error: (error as Error).message });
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
