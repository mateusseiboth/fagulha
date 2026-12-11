/**
 * Animação de entrada do balão: só a mensagem que acabou de chegar, e uma vez só. A lista monta e
 * desmonta balões ao rolar e ao receber histórico; animar todos fazia a conversa inteira piscar.
 */
import { describe, expect, test } from "bun:test";
import { createEntrance, ENTRANCE_FRESH_MS } from "@core/chat/entrance";

const AGORA = 1_000_000;

describe("createEntrance", () => {
  test("mensagem que acabou de chegar anima uma vez só", () => {
    const claim = createEntrance(() => AGORA);
    expect(claim({ id: "a", timestamp: AGORA - 100 })).toBe(true);
    expect(claim({ id: "a", timestamp: AGORA - 100 })).toBe(false);
    expect(claim({ id: "b", timestamp: AGORA })).toBe(true);
  });

  test("histórico não anima", () => {
    const claim = createEntrance(() => AGORA);
    expect(claim({ id: "a", timestamp: AGORA - ENTRANCE_FRESH_MS - 1 })).toBe(false);
  });

  test("não guarda id que já passou do prazo", () => {
    let agora = AGORA;
    const claim = createEntrance(() => agora);
    claim({ id: "a", timestamp: agora });
    agora += ENTRANCE_FRESH_MS * 2;
    claim({ id: "b", timestamp: agora });
    expect(claim.size()).toBe(1);
  });
});
