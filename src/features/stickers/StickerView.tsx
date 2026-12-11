import { BookmarkPlus, Check, ImageOff } from "lucide-react";
import type { StickerRef } from "@core/dino/dinoContent";
import { useStickers } from "@features/stickers/useStickers";
import { openSingleImage } from "@features/viewer/viewerItems";

const SOURCE_URL: {
  [S in StickerRef["source"]]: (s: Extract<StickerRef, { source: S }>) => string | undefined;
} = {
  inline: (s) => `data:${s.mime};base64,${s.data}`,
  url: (s) => s.url,
  // Busca no PubSub entra junto com o envio de figurinha grande.
  pubsub: () => undefined,
};

const SaveButton = ({ sticker }: { sticker: Extract<StickerRef, { source: "inline" }> }) => {
  const { data: stickers = [], saveReceived } = useStickers();
  const saved = stickers.some((s) => s.data === sticker.data);
  return (
    <button
      onClick={() => saveReceived({ mime: sticker.mime, data: sticker.data })}
      disabled={saved}
      title={saved ? "Já está na sua coleção" : "Salvar na minha coleção"}
      className="absolute -top-2 -right-2 hidden size-7 items-center justify-center rounded-full border border-ink-700 bg-ink-850 text-ink-300 shadow-lg group-hover/sticker:flex hover:text-brand-300 disabled:text-emerald-400"
    >
      {saved ? <Check className="size-3.5" /> : <BookmarkPlus className="size-3.5" />}
    </button>
  );
};

export const StickerView = ({ sticker }: { sticker: StickerRef }) => {
  const src = (SOURCE_URL[sticker.source] as (s: StickerRef) => string | undefined)(sticker);
  if (!src)
    return (
      <div className="flex size-40 flex-col items-center justify-center gap-2 rounded-2xl bg-ink-800 text-xs text-ink-500">
        <ImageOff className="size-6" />
        Figurinha indisponível
      </div>
    );
  return (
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
      {sticker.source === "inline" ? <SaveButton sticker={sticker} /> : null}
    </div>
  );
};
