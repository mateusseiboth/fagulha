/** Preferências do usuário guardadas neste computador. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { AUTO_AWAY_AFTER_SECONDS } from "@core/presence/presencePolicy";

export interface VacationSettings {
  enabled: boolean;
  text: string;
}

interface SettingsStore {
  vacation: VacationSettings;
  /** Tempo sem usar o computador até ficar ausente. `0`: nunca. */
  awayAfterSeconds: number;
  settingsOpen: boolean;
  setVacation(vacation: VacationSettings): void;
  setAwayAfterSeconds(seconds: number): void;
  openSettings(): void;
  closeSettings(): void;
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      vacation: { enabled: false, text: "" },
      awayAfterSeconds: AUTO_AWAY_AFTER_SECONDS,
      settingsOpen: false,
      setVacation: (vacation) => set({ vacation }),
      setAwayAfterSeconds: (awayAfterSeconds) => set({ awayAfterSeconds }),
      openSettings: () => set({ settingsOpen: true }),
      closeSettings: () => set({ settingsOpen: false }),
    }),
    {
      name: "fagulha.settings",
      partialize: (s) => ({ vacation: s.vacation, awayAfterSeconds: s.awayAfterSeconds }),
    },
  ),
);
