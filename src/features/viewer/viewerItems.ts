/** Monta a lista navegável do visualizador a partir dos arquivos de uma conversa. */
import type { FileContent } from "@core/chat/chatContent";
import { platform } from "@lib/platform";
import { useChatStore } from "@stores/useChatStore";
import { useTransferStore, type Transfer } from "@stores/useTransferStore";
import { useViewerStore, type ViewerItem } from "@stores/useViewerStore";

const toViewerItem = (transfer: Transfer | undefined): ViewerItem | undefined => {
  if (!transfer) return undefined;
  const url = transfer.url ?? (transfer.path ? platform.fileUrl(transfer.path) : undefined);
  if (!url) return undefined;
  return {
    id: transfer.id,
    name: transfer.name,
    mime: transfer.mime,
    size: transfer.size,
    url,
    ...(transfer.path ? { path: transfer.path } : {}),
  };
};

export const conversationFiles = (conversationId: string) => {
  const transfers = useTransferStore.getState().transfers;
  return (useChatStore.getState().messages[conversationId] ?? [])
    .filter((m): m is typeof m & { content: FileContent } => m.content.kind === "file")
    .map((m) => toViewerItem(transfers[m.content.transferId]))
    .filter((item): item is ViewerItem => !!item);
};

/** Abre o arquivo no visualizador, navegando entre os outros da mesma conversa. */
export const openInViewer = (conversationId: string, transferId: string) => {
  const items = conversationFiles(conversationId);
  const index = items.findIndex((i) => i.id === transferId);
  if (index < 0) return;
  useViewerStore.getState().open(items, index);
};

export const openSingleImage = (item: ViewerItem) => useViewerStore.getState().open([item], 0);
