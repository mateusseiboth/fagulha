/** Visualizador interno: a lista do que dá para navegar (← →) e qual está aberto. */
import { create } from "zustand";

export interface ViewerItem {
  id: string;
  name: string;
  mime: string;
  size: number;
  url: string;
  path?: string;
}

interface ViewerStore {
  items: ViewerItem[];
  index: number;
  open(items: ViewerItem[], index: number): void;
  close(): void;
  move(step: 1 | -1): void;
}

export const useViewerStore = create<ViewerStore>()((set) => ({
  items: [],
  index: 0,
  open: (items, index) => set({ items, index }),
  close: () => set({ items: [], index: 0 }),
  move: (step) =>
    set((s) => ({ index: (s.index + step + s.items.length) % Math.max(s.items.length, 1) })),
}));
