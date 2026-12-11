import { BookmarkPlus, Check, ImageOff, Loader2 } from "lucide-react";
import type { StickerRef } from "@core/dino/dinoContent";
import { useStickers } from "@features/stickers/useStickers";
import { usePubsubSticker } from "@features/stickers/usePubsubSticker";
import { openSingleImage } from "@features/viewer/viewerItems";

type StickerFile = { mime: string; data: string };

const SaveButton = ({ sticker }: { sticker: StickerFile }) => {
  const { data: stickers = [], saveReceived } = useStickers();
  const saved = stickers.some((s) => s.data === sticker.data);
  return (
    <button
      onClick={() => saveReceived(sticker)}
      disabled={saved}
      title={saved ? "Já está na sua coleção" : "Salvar na minha coleção"}
      className="absolute -top-2 -right-2 hidden size-7 items-center justify-center rounded-full border border-ink-700 bg-ink-850 text-ink-300 shadow-lg group-hover/sticker:flex hover:text-brand-300 disabled:text-emerald-400"
    >
      {saved ? <Check className="size-3.5" /> : <BookmarkPlus className="size-3.5" />}
    </button>
  );
};

const StickerFrame = ({ children }: { children: React.ReactNode }) => (
  <div className="flex size-40 flex-col items-center justify-center gap-2 rounded-2xl bg-ink-800 text-xs text-ink-500">
    {children}
  </div>
);

const Unavailable = () => (
  <StickerFrame>
    <ImageOff className="size-6" />
    Figurinha indisponível
  </StickerFrame>
);

const StickerImage = ({ src, file }: { src: string; file?: StickerFile }) => (
  <div className="group/sticker relative">
    <img
      onClick={() =>
        openSingleImage({
          id: src.slice(-32),
          name: "Figurinha",
          mime: "image/png",
          size: 0,
          url: src,
        })
      }
      src={src}
      alt="Figurinha"
      className="max-h-44 max-w-44 cursor-zoom-in object-contain drop-shadow-lg"
      draggable={false}
      loading="lazy"
    />
    {file ? <SaveButton sticker={file} /> : null}
  </div>
);

const dataUrl = ({ mime, data }: StickerFile) => `data:${mime};base64,${data}`;

const PubsubSticker = ({ sticker }: { sticker: Extract<StickerRef, { source: "pubsub" }> }) => {
  const { data, isLoading } = usePubsubSticker(sticker);
  if (isLoading)
    return (
      <StickerFrame>
        <Loader2 className="size-6 animate-spin" />
      </StickerFrame>
    );
  if (!data) return <Unavailable />;
  return <StickerImage src={dataUrl(data)} file={data} />;
};

const VIEWS: {
  [S in StickerRef["source"]]: (s: Extract<StickerRef, { source: S }>) => React.ReactNode;
} = {
  inline: (s) => <StickerImage src={dataUrl(s)} file={s} />,
  url: (s) => <StickerImage src={s.url} />,
  pubsub: (s) => <PubsubSticker sticker={s} />,
};

export const StickerView = ({ sticker }: { sticker: StickerRef }) =>
  (VIEWS[sticker.source] as (s: StickerRef) => React.ReactNode)(sticker);
