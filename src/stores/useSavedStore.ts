/**
 * Mensagens salvas e lembretes, guardados neste computador. Cada item leva uma cópia leve da
 * mensagem (figurinha sem os bytes): a conversa pode não estar carregada quando o item é aberto.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { lightContent } from "@core/chat/conversationReducer";
import { splitDue } from "@core/chat/reminders";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

export interface SavedMessage {
  key: string;
  message: ChatMessage;
  savedAt: number;
}

export interface Reminder {
  id: string;
  message: ChatMessage;
  dueAt: number;
}

interface SavedStore {
  saved: SavedMessage[];
  reminders: Reminder[];
  toggleSaved(message: ChatMessage): void;
  addReminder(message: ChatMessage, dueAt: number): void;
  removeReminder(id: string): void;
  /** Tira e devolve os lembretes que já venceram. */
  takeDue(now: number): Reminder[];
}

export const savedKeyOf = (message: ChatMessage) => `${message.conversationId}|${message.id}`;

export const useSavedStore = create<SavedStore>()(
  persist(
    (set, get) => ({
      saved: [],
      reminders: [],
      toggleSaved: (message) =>
        set((s) => {
          const key = savedKeyOf(message);
          const others = s.saved.filter((item) => item.key !== key);
          if (others.length < s.saved.length) return { saved: others };
          return {
            saved: [{ key, message: lightContent(message), savedAt: Date.now() }, ...others],
          };
        }),
      addReminder: (message, dueAt) =>
        set((s) => ({
          reminders: [
            ...s.reminders,
            { id: crypto.randomUUID(), message: lightContent(message), dueAt },
          ].toSorted((a, b) => a.dueAt - b.dueAt),
        })),
      removeReminder: (id) => set((s) => ({ reminders: s.reminders.filter((r) => r.id !== id) })),
      takeDue: (now) => {
        const { due, pending } = splitDue(get().reminders, now);
        if (due.length > 0) set({ reminders: pending });
        return due;
      },
    }),
    { name: "fagulha.saved" },
  ),
);

export const useIsSaved = (message: ChatMessage) =>
  useSavedStore((s) => s.saved.some((item) => item.key === savedKeyOf(message)));
