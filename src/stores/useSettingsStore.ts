/** Preferências do usuário guardadas neste computador. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { AUTO_AWAY_AFTER_SECONDS } from "@core/presence/presencePolicy";
import { DEFAULT_ACCENT, type Accent } from "@core/theme/accent";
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
  accent: Accent;
  /** Grupos fechados na aba Contatos. */
  collapsedGroups: Record<string, boolean>;
  /** Início automático já foi ligado uma vez (depois disso vale o que a pessoa escolher). */
  autostartConfigured: boolean;
  /** Palavras que a pessoa pôs no dicionário (minúsculas). */
  spellingWords: string[];
  /** Cartão com título e imagem embaixo da mensagem com link. */
  linkPreviews: boolean;
  /** Texto da mensagem na notificação. Desligado: só quem enviou (decisão do dono). */
  notificationText: boolean;
  settingsOpen: boolean;
  setVacation(vacation: VacationSettings): void;
  setAwayAfterSeconds(seconds: number): void;
  toggleTheme(): void;
  setAccent(accent: Accent): void;
  toggleGroup(group: string): void;
  markAutostartConfigured(): void;
  addSpellingWord(word: string): void;
  toggleLinkPreviews(): void;
  toggleNotificationText(): void;
  openSettings(): void;
  closeSettings(): void;
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      vacation: { enabled: false, text: "" },
      awayAfterSeconds: AUTO_AWAY_AFTER_SECONDS,
      theme: DEFAULT_THEME,
      accent: DEFAULT_ACCENT,
      collapsedGroups: {},
      autostartConfigured: false,
      spellingWords: [],
      linkPreviews: true,
      notificationText: false,
      settingsOpen: false,
      setVacation: (vacation) => set({ vacation }),
      setAwayAfterSeconds: (awayAfterSeconds) => set({ awayAfterSeconds }),
      toggleTheme: () => set((s) => ({ theme: nextTheme(s.theme) })),
      setAccent: (accent) => set({ accent }),
      toggleGroup: (group) =>
        set((s) => ({
          collapsedGroups: { ...s.collapsedGroups, [group]: !s.collapsedGroups[group] },
        })),
      markAutostartConfigured: () => set({ autostartConfigured: true }),
      addSpellingWord: (word) =>
        set((s) => ({
          spellingWords: [...new Set([...s.spellingWords, word.toLocaleLowerCase("pt-BR")])],
        })),
      toggleLinkPreviews: () => set((s) => ({ linkPreviews: !s.linkPreviews })),
      toggleNotificationText: () => set((s) => ({ notificationText: !s.notificationText })),
      openSettings: () => set({ settingsOpen: true }),
      closeSettings: () => set({ settingsOpen: false }),
    }),
    {
      name: "fagulha.settings",
      partialize: (s) => ({
        vacation: s.vacation,
        awayAfterSeconds: s.awayAfterSeconds,
        theme: s.theme,
        accent: s.accent,
        collapsedGroups: s.collapsedGroups,
        autostartConfigured: s.autostartConfigured,
        spellingWords: s.spellingWords,
        linkPreviews: s.linkPreviews,
        notificationText: s.notificationText,
      }),
    },
  ),
);
