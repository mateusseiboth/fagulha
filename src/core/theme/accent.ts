/**
 * Cor de destaque da interface. As paletas ficam no `index.css` (`[data-accent=…]`), que troca as
 * variáveis `brand` e `ember`; o laranja é o padrão do `@theme`.
 */
export const ACCENT_LABELS = {
  orange: "Laranja",
  blue: "Azul",
  teal: "Turquesa",
  green: "Verde",
  purple: "Roxo",
  pink: "Rosa",
} as const;

export type Accent = keyof typeof ACCENT_LABELS;

export const DEFAULT_ACCENT: Accent = "orange";

export const ACCENTS = Object.keys(ACCENT_LABELS) as Accent[];
