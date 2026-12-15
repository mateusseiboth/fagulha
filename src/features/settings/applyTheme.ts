/**
 * Aplica o tema e a cor de destaque guardados antes do primeiro desenho e a cada troca. O
 * `color-scheme` da página é que escolhe o lado de cada `light-dark()`; a barra de título da
 * janela acompanha. A cor de destaque é o `data-accent` da raiz (paletas no `index.css`).
 */
import type { Accent } from "@core/theme/accent";
import type { Theme } from "@core/theme/theme";
import { platform } from "@lib/platform";
import { useSettingsStore } from "@stores/useSettingsStore";

const applyTheme = (theme: Theme) => {
  document.documentElement.style.colorScheme = theme;
  void platform.setWindowTheme(theme).catch(() => undefined);
};

const applyAccent = (accent: Accent) => {
  document.documentElement.dataset.accent = accent;
};

const initial = useSettingsStore.getState();
applyTheme(initial.theme);
applyAccent(initial.accent);

useSettingsStore.subscribe((state, previous) => {
  if (state.theme !== previous.theme) applyTheme(state.theme);
  if (state.accent !== previous.accent) applyAccent(state.accent);
});
