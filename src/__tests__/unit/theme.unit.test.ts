/**
 * Tema claro e escuro: alternância e contraste das cores. As cores saem do index.css de verdade
 * (`light-dark(claro, escuro)`), então mudar uma cor para algo ilegível reprova aqui.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { nextTheme } from "@core/theme/theme";

const css = readFileSync("src/index.css", "utf8");

const colorOf = (name: string, theme: "light" | "dark") => {
  const pair = css.match(
    new RegExp(`--color-${name}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\)`),
  );
  if (!pair) throw new Error(`cor sem par claro/escuro: ${name}`);
  return theme === "light" ? pair[1]! : pair[2]!;
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
};

test("alterna entre claro e escuro", () => {
  expect(nextTheme("dark")).toBe("light");
  expect(nextTheme("light")).toBe("dark");
});

describe("contraste", () => {
  const BACKGROUNDS = ["ink-950", "ink-900", "ink-850", "ink-800"];

  test.each(["ink-100", "ink-200", "ink-300", "ink-400"])(
    "texto %s é legível nos dois temas",
    (text) => {
      for (const theme of ["light", "dark"] as const)
        for (const bg of BACKGROUNDS)
          expect(contrast(colorOf(text, theme), colorOf(bg, theme))).toBeGreaterThanOrEqual(4.5);
    },
  );

  test.each([
    "ink-500",
    "brand-200",
    "brand-300",
    "ember-400",
    "red-200",
    "red-300",
    "emerald-400",
    "amber-200",
    "amber-300",
    "sky-200",
    "sky-300",
  ])("%s é legível no tema claro", (text) => {
    for (const bg of ["ink-950", "ink-900", "ink-850"])
      expect(contrast(colorOf(text, "light"), colorOf(bg, "light"))).toBeGreaterThanOrEqual(4.5);
  });
});
