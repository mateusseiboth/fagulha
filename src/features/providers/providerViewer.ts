/** Mídia do WhatsApp/Telegram no visualizador interno: baixa se precisar e navega pela conversa. */
import type { ExternalProvider, SidecarMessage } from "@core/sidecar/sidecarTypes";
import { platform } from "@lib/platform";
import { useProviderStore } from "@stores/useProviderStore";
import { useViewerStore, type ViewerItem } from "@stores/useViewerStore";
import { downloadMedia } from "@features/providers/providerService";

const NAME_BY_KIND: Record<string, string> = {
  image: "imagem.jpg",
  sticker: "figurinha.webp",
  video: "video.mp4",
  audio: "audio",
  voice: "audio",
  document: "documento",
};

export const viewerItemOf = (m: SidecarMessage): ViewerItem | undefined => {
  if (!m.media?.path) return undefined;
  return {
    id: m.id,
    name: m.media.fileName ?? NAME_BY_KIND[m.media.kind] ?? "arquivo",
    mime: m.media.mime,
    size: m.media.size ?? 0,
    url: platform.fileUrl(m.media.path),
    path: m.media.path,
  };
};

/** Baixa (se ainda não baixou) e abre, navegando entre as mídias já baixadas da conversa. */
export const openProviderMedia = async (provider: ExternalProvider, message: SidecarMessage) => {
  await downloadMedia(provider, message);
  const messages = useProviderStore.getState().data[provider].messages[message.chatId] ?? [];
  const items = messages.map(viewerItemOf).filter((i): i is ViewerItem => !!i);
  const index = items.findIndex((i) => i.id === message.id);
  if (index >= 0) useViewerStore.getState().open(items, index);
};
