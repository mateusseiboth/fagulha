/**
 * Arquivo solto na janela vai para onde caiu: sobre o painel de figurinhas vira figurinha, fora
 * dele vira anexo da conversa. O evento nativo é um só para a janela inteira. Puro, sem DOM.
 */
import { describe, expect, test } from "bun:test";
import { acceptsDrop } from "@core/transfer/dropZone";

describe("acceptsDrop", () => {
  test("a conversa (sem zona) recebe o que caiu fora de qualquer zona", () => {
    expect(acceptsDrop(undefined, undefined)).toBe(true);
    expect(acceptsDrop(undefined, "stickers")).toBe(false);
  });

  test("o painel de figurinhas só recebe o que caiu nele", () => {
    expect(acceptsDrop("stickers", "stickers")).toBe(true);
    expect(acceptsDrop("stickers", undefined)).toBe(false);
  });
});
