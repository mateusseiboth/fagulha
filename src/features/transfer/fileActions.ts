/**
 * Ações de arquivo: enviar (vira mensagem na conversa + transferência), responder oferta e
 * tratar o que chega. A store guarda o estado; a sessão faz o protocolo.
 */
import type { FileContent } from "@core/chat/chatContent";
import { shouldAutoAccept } from "@core/transfer/transferPolicy";
import { bareJid } from "@core/xmpp/jid";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import type { FileOffer } from "@core/xmpp/stanzas/fileTransfer";
import { platform } from "@lib/platform";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { isImageMime, toBlobUrl, useTransferStore } from "@stores/useTransferStore";
import { getSession } from "@features/xmpp/xmppRuntime";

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

const sendOne = async (conversationId: string, file: File) => {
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
      onProgress: (sent) => transfers().update(localId, { status: "transferring", progress: sent }),
    });
    transfers().update(localId, { status: "done", progress: bytes.length });
  } catch (error) {
    transfers().update(localId, { status: "failed", error: (error as Error).message });
  }
};

export const sendFiles = (conversationId: string, files: readonly File[]) =>
  Promise.all(files.map((f) => sendOne(conversationId, f)));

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
  useChatStore
    .getState()
    .addMessages([
      fileMessage(offer.sid, offer.from, "in", {
        name: offer.name,
        size: offer.size,
        mime: offer.mime,
      }),
    ]);
  respondToOffer(offer.sid, shouldAutoAccept({ size: offer.size }));
};

export const onFileProgress = (sid: string, received: number) =>
  transfers().update(sid, { status: "transferring", progress: received });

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
  } catch (error) {
    transfers().update(sid, { status: "failed", error: (error as Error).message });
  }
};
