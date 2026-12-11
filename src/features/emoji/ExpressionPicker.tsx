import { useState, type ReactNode } from "react";
import { cn } from "@lib/cn";
import { EmojiPicker } from "@features/emoji/EmojiPicker";
import type { StoredSticker } from "@features/stickers/stickerLibrary";
import { StickerPicker } from "@features/stickers/StickerPicker";

export interface ExtraTab {
  id: string;
  label: string;
  render: () => ReactNode;
}

/**
 * Painel único de expressão, como no WhatsApp e no Element: emoji e figurinha lado a lado.
 * O WhatsApp/Telegram acrescenta a aba com as figurinhas da própria conta.
 */
export const ExpressionPicker = ({
  onEmoji,
  onSticker,
  extraTabs = [],
}: {
  onEmoji: (emoji: string) => void;
  onSticker: (sticker: StoredSticker) => void;
  extraTabs?: ExtraTab[];
}) => {
  const tabs: ExtraTab[] = [
    { id: "emoji", label: "Emoji", render: () => <EmojiPicker onPick={onEmoji} /> },
    ...extraTabs,
    {
      id: "stickers",
      label: extraTabs.length > 0 ? "Minhas" : "Figurinhas",
      render: () => <StickerPicker onPick={onSticker} />,
    },
  ];
  const [tab, setTab] = useState(tabs[0]!.id);
  const current = tabs.find((t) => t.id === tab) ?? tabs[0]!;

  return (
    <div className="w-[380px] animate-pop-in rounded-2xl border border-ink-700 bg-ink-850 p-3 shadow-2xl shadow-black/50">
      <div className="mb-3 flex gap-1 rounded-xl bg-ink-900 p-1">
        {tabs.map((t) => (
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
      {current.render()}
    </div>
  );
};
