/** Efeito visual em curso (`/party`, `/space`, `/attention`). */
import { create } from "zustand";
import type { DinoEvent } from "@core/dino/dinoContent";

interface EffectsStore {
  current?: { event: DinoEvent; id: number };
  play(event: DinoEvent): void;
  clear(): void;
}

export const useEffectsStore = create<EffectsStore>()((set) => ({
  play: (event) => set({ current: { event, id: Date.now() } }),
  clear: () => set({ current: undefined }),
}));
