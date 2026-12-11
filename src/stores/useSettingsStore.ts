/** Preferências do usuário guardadas neste computador. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { AUTO_AWAY_AFTER_SECONDS } from "@core/presence/presencePolicy";
import { DEFAULT_THEME, nextTheme, type Theme } from "@core/theme/theme";

export interface VacationSettings {
  enabled: boolean;
  text: string;
}

interface SettingsStore {
  vacation: VacationSettings;
  /** Tempo sem usar o computador até ficar ausente. `0`: nunca. */
  awayAfterSeconds: number;
  theme: Theme;
  /** Grupos fechados na aba Contatos. */
  collapsedGroups: Record<string, boolean>;
  settingsOpen: boolean;
  setVacation(vacation: VacationSettings): void;
  setAwayAfterSeconds(seconds: number): void;
  toggleTheme(): void;
  toggleGroup(group: string): void;
  openSettings(): void;
  closeSettings(): void;
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      vacation: { enabled: false, text: "" },
      awayAfterSeconds: AUTO_AWAY_AFTER_SECONDS,
      theme: DEFAULT_THEME,
      collapsedGroups: {},
      settingsOpen: false,
      setVacation: (vacation) => set({ vacation }),
      setAwayAfterSeconds: (awayAfterSeconds) => set({ awayAfterSeconds }),
      toggleTheme: () => set((s) => ({ theme: nextTheme(s.theme) })),
      toggleGroup: (group) =>
        set((s) => ({
          collapsedGroups: { ...s.collapsedGroups, [group]: !s.collapsedGroups[group] },
        })),
      openSettings: () => set({ settingsOpen: true }),
      closeSettings: () => set({ settingsOpen: false }),
    }),
    {
      name: "fagulha.settings",
      partialize: (s) => ({
        vacation: s.vacation,
        awayAfterSeconds: s.awayAfterSeconds,
        theme: s.theme,
        collapsedGroups: s.collapsedGroups,
      }),
    },
  ),
);
