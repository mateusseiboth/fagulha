import { useState } from "react";
import { cn } from "@lib/cn";
import { EmojiPicker } from "@features/emoji/EmojiPicker";
import type { StoredSticker } from "@features/stickers/stickerLibrary";
import { StickerPicker } from "@features/stickers/StickerPicker";

type Tab = "emoji" | "stickers";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "emoji", label: "Emoji" },
  { id: "stickers", label: "Figurinhas" },
];

/** Painel único de expressão, como no WhatsApp e no Element: emoji e figurinha lado a lado. */
export const ExpressionPicker = ({
  onEmoji,
  onSticker,
}: {
  onEmoji: (emoji: string) => void;
  onSticker: (sticker: StoredSticker) => void;
}) => {
  const [tab, setTab] = useState<Tab>("emoji");
  return (
    <div className="w-[360px] animate-pop-in rounded-2xl border border-ink-700 bg-ink-850 p-3 shadow-2xl shadow-black/50">
      <div className="mb-3 flex gap-1 rounded-xl bg-ink-900 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "flex-1 rounded-lg py-1.5 text-xs font-medium text-ink-400 hover:text-ink-200",
              tab === t.id && "bg-ink-750 text-ink-100 shadow",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "emoji" ? <EmojiPicker onPick={onEmoji} /> : <StickerPicker onPick={onSticker} />}
    </div>
  );
};
