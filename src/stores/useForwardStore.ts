/**
 * Mensagens marcadas no chat da empresa (copiar, apagar e encaminhar várias). Vale só na conversa
 * onde começou.
 */
import { create } from "zustand";

interface ForwardStore {
  conversationId?: string;
  selected: string[];
  pickerOpen: boolean;
  start(conversationId: string, messageId: string): void;
  toggle(messageId: string): void;
  cancel(): void;
  openPicker(): void;
  closePicker(): void;
}

export const useForwardStore = create<ForwardStore>()((set) => ({
  selected: [],
  pickerOpen: false,
  start: (conversationId, messageId) => set({ conversationId, selected: [messageId] }),
  toggle: (messageId) =>
    set((s) => ({
      selected: s.selected.includes(messageId)
        ? s.selected.filter((id) => id !== messageId)
        : [...s.selected, messageId],
    })),
  cancel: () => set({ conversationId: undefined, selected: [], pickerOpen: false }),
  openPicker: () => set({ pickerOpen: true }),
  closePicker: () => set({ pickerOpen: false }),
}));

/** Seleção ligada nesta conversa. */
export const useSelecting = (conversationId: string) =>
  useForwardStore((s) => s.conversationId === conversationId);
