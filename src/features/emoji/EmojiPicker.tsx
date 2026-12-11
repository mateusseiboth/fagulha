import { useState } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { cn } from "@lib/cn";
import { EMOJI_CATEGORIES } from "@features/emoji/emojiData";

const RECENT_LIMIT = 24;

const useRecentEmojis = create<{ recent: string[]; push(emoji: string): void }>()(
  persist(
    (set) => ({
      recent: [],
      push: (emoji) =>
        set((s) => ({
          recent: [emoji, ...s.recent.filter((e) => e !== emoji)].slice(0, RECENT_LIMIT),
        })),
    }),
    { name: "fagulha.emojis" },
  ),
);

export const EmojiPicker = ({ onPick }: { onPick: (emoji: string) => void }) => {
  const recent = useRecentEmojis((s) => s.recent);
  const push = useRecentEmojis((s) => s.push);
  const [category, setCategory] = useState<string>(recent.length > 0 ? "recent" : "smileys");

  const categories = [
    ...(recent.length > 0 ? [{ id: "recent", label: "Recentes", icon: "🕘", emojis: recent }] : []),
    ...EMOJI_CATEGORIES,
  ];
  const current = categories.find((c) => c.id === category) ?? categories[0];

  const pick = (emoji: string) => {
    push(emoji);
    onPick(emoji);
  };

  return (
    <div>
      <div className="mb-2 flex gap-0.5 overflow-x-auto border-b border-ink-750 pb-2">
        {categories.map((c) => (
          <button
            key={c.id}
            title={c.label}
            onClick={() => setCategory(c.id)}
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-lg text-lg hover:bg-ink-750",
              category === c.id && "bg-ink-750",
            )}
          >
            {c.icon}
          </button>
        ))}
      </div>
      <p className="mb-1 px-1 text-[11px] font-medium tracking-wide text-ink-500 uppercase">
        {current?.label}
      </p>
      <div className="grid max-h-64 grid-cols-8 gap-0.5 overflow-y-auto">
        {current?.emojis.map((emoji) => (
          <button
            key={emoji}
            onClick={() => pick(emoji)}
            className="flex size-9 items-center justify-center rounded-lg text-[22px] transition-transform hover:scale-110 hover:bg-ink-750"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
};
