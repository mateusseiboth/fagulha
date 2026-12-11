/** Preferências do usuário guardadas neste computador. */
import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface VacationSettings {
  enabled: boolean;
  text: string;
}

interface SettingsStore {
  vacation: VacationSettings;
  settingsOpen: boolean;
  setVacation(vacation: VacationSettings): void;
  openSettings(): void;
  closeSettings(): void;
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      vacation: { enabled: false, text: "" },
      settingsOpen: false,
      setVacation: (vacation) => set({ vacation }),
      openSettings: () => set({ settingsOpen: true }),
      closeSettings: () => set({ settingsOpen: false }),
    }),
    { name: "fagulha.settings", partialize: (s) => ({ vacation: s.vacation }) },
  ),
);
