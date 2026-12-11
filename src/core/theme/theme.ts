/** Tema da interface. As cores de cada um ficam em pares no `index.css` (`light-dark`). */
export type Theme = "dark" | "light";

export const DEFAULT_THEME: Theme = "dark";

const NEXT: Record<Theme, Theme> = { dark: "light", light: "dark" };

export const nextTheme = (theme: Theme) => NEXT[theme];
