import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { ExternalProvider, StickerItem } from "@core/sidecar/sidecarTypes";
import { platform } from "@lib/platform";
import {
  downloadAccountSticker,
  enqueueDownload,
  listAccountStickers,
  onStickersChanged,
} from "@features/providers/providerService";

const GROUP_LABEL: Record<StickerItem["group"], string> = {
  favorite: "Favoritas",
  recent: "Recentes",
  set: "Pacotes",
};

const isVideo = (mime: string) => mime.startsWith("video/");

/** Vídeo (figurinha animada do Telegram), imagem, ou carregando enquanto não chegou. */
const renderSticker = (src: string | undefined, downloadedMime: string | undefined) => {
  if (!src) return <Loader2 className="size-4 animate-spin text-ink-600" />;
  if (downloadedMime && isVideo(downloadedMime))
    return <video src={src} autoPlay loop muted playsInline className="max-h-full max-w-full" />;
  return <img src={src} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />;
};

/** Figurinha da conta: mostra a miniatura e baixa o arquivo na fila (só quando aparece na tela). */
const StickerCell = ({
  provider,
  item,
  onPick,
}: {
  provider: ExternalProvider;
  item: StickerItem;
  onPick: (item: StickerItem) => void;
}) => {
  const [path, setPath] = useState(item.path);
  useEffect(() => {
    if (path) return;
    let alive = true;
    void enqueueDownload(() => downloadAccountSticker(provider, item.id)).then(
      (downloaded) => alive && downloaded && setPath(downloaded),
    );
    return () => {
      alive = false;
    };
  }, [provider, item.id, path]);

  const src = path
    ? platform.fileUrl(path)
    : item.thumbnail
      ? `data:image/webp;base64,${item.thumbnail}`
      : undefined;
  const view = renderSticker(src, path ? item.mime : undefined);

  return (
    <button
      onClick={() => onPick(item)}
      className="flex aspect-square w-full items-center justify-center rounded-xl bg-ink-800 p-1.5 transition-transform hover:scale-105 hover:bg-ink-750"
    >
      {view}
    </button>
  );
};

/** As figurinhas da própria conta do WhatsApp/Telegram: favoritas, recentes e pacotes. */
export const AccountStickerPicker = ({
  provider,
  onPick,
}: {
  provider: ExternalProvider;
  onPick: (item: StickerItem) => void;
}) => {
  const queryClient = useQueryClient();
  const {
    data = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ["account-stickers", provider],
    queryFn: () => listAccountStickers(provider),
    staleTime: 60_000,
  });

  useEffect(
    () =>
      onStickersChanged(
        (changed) =>
          changed === provider &&
          void queryClient.invalidateQueries({ queryKey: ["account-stickers", provider] }),
      ),
    [provider, queryClient],
  );

  if (isLoading) return <Loader2 className="mx-auto my-10 size-5 animate-spin text-ink-500" />;
  if (error)
    return (
      <p className="py-8 text-center text-xs text-ink-500">
        Não foi possível carregar as figurinhas da conta.
      </p>
    );
  if (data.length === 0)
    return (
      <p className="py-8 text-center text-xs text-ink-500">Nenhuma figurinha na conta ainda.</p>
    );

  const groups = [
    ...Map.groupBy(data, (s) =>
      s.group === "set" ? (s.setTitle ?? GROUP_LABEL.set) : GROUP_LABEL[s.group],
    ).entries(),
  ];
  return (
    <div className="max-h-80 overflow-y-auto pr-1">
      {groups.map(([title, items]) => (
        <section key={title} className="mb-3">
          <p className="mb-1.5 px-1 text-[11px] font-medium tracking-wide text-ink-500 uppercase">
            {title}
          </p>
          <div className="grid grid-cols-5 gap-1.5">
            {items.map((item) => (
              <StickerCell key={item.id} provider={provider} item={item} onPick={onPick} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};
