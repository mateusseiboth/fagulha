/**
 * Aplica o tema guardado antes do primeiro desenho e a cada troca. O `color-scheme` da página é
 * que escolhe o lado de cada `light-dark()`; a barra de título da janela acompanha.
 */
import type { Theme } from "@core/theme/theme";
import { platform } from "@lib/platform";
import { useSettingsStore } from "@stores/useSettingsStore";

const applyTheme = (theme: Theme) => {
  document.documentElement.style.colorScheme = theme;
  void platform.setWindowTheme(theme).catch(() => undefined);
};

applyTheme(useSettingsStore.getState().theme);

useSettingsStore.subscribe((state, previous) => {
  if (state.theme !== previous.theme) applyTheme(state.theme);
});
