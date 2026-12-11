import { ImagePlus, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { MAX_STICKER_BYTES } from "@core/stickers/stickerPolicy";
import { DROP_ZONE_ATTRIBUTE } from "@core/transfer/dropZone";
import { cn } from "@lib/cn";
import { describePicked, platform, readPickedFile, type PickedFile } from "@lib/platform";
import type { StoredSticker } from "@features/stickers/stickerLibrary";
import { useStickers } from "@features/stickers/useStickers";

const filesOf = (list: FileList | null | undefined) => [...(list ?? [])];

const STICKER_ZONE = "stickers";

export const StickerPicker = ({ onPick }: { onPick: (sticker: StoredSticker) => void }) => {
  const { data: stickers = [], importStickers, removeSticker, isImporting } = useStickers();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  // Arquivo do disco só é lido se couber numa figurinha: soltar um arquivo de 4 GB aqui não trava.
  const importPicked = useCallback(
    async (picked: PickedFile[]) =>
      importStickers(
        await Promise.all(
          picked.filter((p) => describePicked(p).size <= MAX_STICKER_BYTES).map(readPickedFile),
        ),
      ),
    [importStickers],
  );

  // Ctrl+V com uma imagem copiada adiciona direto na coleção.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      // Colar na caixa de texto é anexo da mensagem (o Composer trata e marca o evento).
      if (event.defaultPrevented) return;
      const files = filesOf(event.clipboardData?.files);
      if (files.length === 0) return;
      event.preventDefault();
      void importStickers(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [importStickers]);

  // App instalado: o arquivo solto chega pelo evento nativo, não pelo onDrop do HTML.
  useEffect(
    () =>
      platform.onFileDrop({
        zone: STICKER_ZONE,
        onHover: setDragging,
        onDrop: (picked) => void importPicked(picked),
      }),
    [importPicked],
  );

  // Seletor do sistema (deixa digitar o caminho); no navegador cai no input do HTML.
  const pickStickers = async () => {
    const picked = platform.pickFiles();
    if (!picked) return fileRef.current?.click();
    const files = await picked.catch(() => []);
    if (files.length > 0) await importPicked(files);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void importStickers(filesOf(event.dataTransfer.files));
  };

  return (
    <div
      {...{ [DROP_ZONE_ATTRIBUTE]: STICKER_ZONE }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "rounded-xl border border-transparent transition-colors",
        dragging && "border-brand-400 bg-brand-500/10",
      )}
    >
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[11px] font-medium tracking-wide text-ink-500 uppercase">
          Minhas figurinhas
        </p>
        <div className="flex items-center gap-1">
          <button
            onClick={() => void pickStickers()}
            disabled={isImporting}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-brand-300 hover:bg-ink-750"
          >
            <Plus className="size-3.5" />
            Adicionar
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/webp,image/gif,image/jpeg"
          multiple
          hidden
          onChange={(e) => {
            void importStickers(filesOf(e.target.files));
            e.target.value = "";
          }}
        />
      </div>
      {stickers.length === 0 ? (
        <button
          onClick={() => void pickStickers()}
          className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-ink-700 py-8 text-xs text-ink-500 hover:border-brand-500/50 hover:text-ink-300"
        >
          <ImagePlus className="size-6" />
          Arraste, cole (Ctrl+V) ou escolha imagens PNG, WebP ou GIF.
        </button>
      ) : (
        <div className="grid max-h-72 grid-cols-4 gap-2 overflow-y-auto p-0.5">
          {stickers.map((s) => (
            <div key={s.hash} className="group relative">
              <button
                onClick={() => onPick(s)}
                className="flex aspect-square w-full items-center justify-center rounded-xl bg-ink-800 p-1.5 transition-transform hover:scale-105 hover:bg-ink-750"
              >
                <img
                  src={`data:${s.mime};base64,${s.data}`}
                  alt=""
                  className="max-h-full max-w-full object-contain"
                  loading="lazy"
                />
              </button>
              <button
                onClick={() => removeSticker(s.hash)}
                title="Remover da coleção"
                className="absolute -top-1 -right-1 hidden size-5 items-center justify-center rounded-full bg-ink-900 text-ink-400 group-hover:flex hover:text-red-300"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      {stickers.length > 0 ? (
        <p className="mt-2 text-center text-[11px] text-ink-600">
          Arraste ou cole imagens aqui para adicionar.
        </p>
      ) : null}
    </div>
  );
};
