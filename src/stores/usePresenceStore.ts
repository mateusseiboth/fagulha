/** Minha presença: a escolha manual (guardada) e a que está publicada agora. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ManualPresence, ResolvedPresence } from "@core/presence/presencePolicy";

interface PresenceStore {
  manual: ManualPresence;
  published?: ResolvedPresence;
  setManual(manual: ManualPresence): void;
  setPublished(published: ResolvedPresence): void;
}

export const usePresenceStore = create<PresenceStore>()(
  persist(
    (set) => ({
      manual: { show: "online" },
      setManual: (manual) => set({ manual }),
      setPublished: (published) => set({ published }),
    }),
    { name: "fagulha.presence", partialize: (s) => ({ manual: s.manual }) },
  ),
);
