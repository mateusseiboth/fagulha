/** Rascunho de cada conversa (chat da empresa, WhatsApp e Telegram), guardado neste computador. */
import { useCallback } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface DraftStore {
  drafts: Record<string, string>;
  setDraft(key: string, text: string): void;
}

export const useDraftStore = create<DraftStore>()(
  persist(
    (set) => ({
      drafts: {},
      setDraft: (key, text) =>
        set((s) => {
          const { [key]: _old, ...others } = s.drafts;
          return { drafts: text ? { ...others, [key]: text } : others };
        }),
    }),
    { name: "fagulha.drafts" },
  ),
);

type TextUpdate = string | ((current: string) => string);

/** Igual a `useState("")`, mas o texto continua lá ao trocar de conversa e ao reabrir o app. */
export const useDraft = (key: string) => {
  const text = useDraftStore((s) => s.drafts[key] ?? "");
  const setText = useCallback(
    (update: TextUpdate) => {
      const { drafts, setDraft } = useDraftStore.getState();
      const current = drafts[key] ?? "";
      setDraft(key, typeof update === "function" ? update(current) : update);
    },
    [key],
  );
  return [text, setText] as const;
};
