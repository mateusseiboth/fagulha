/**
 * Que mensagem a conversa aberta marca como lida. A última minha não zerava o contador: a conversa
 * com resposta minha no fim ficava com não lidas para sempre. Puro.
 */
import { describe, expect, test } from "bun:test";
import { pickReadTarget } from "@core/sidecar/readTarget";

const dela = (id: string) => ({ id, fromMe: false });
const minha = (id: string) => ({ id, fromMe: true });

describe("pickReadTarget", () => {
  test("última é do outro lado: marca ela", () => {
    expect(pickReadTarget([minha("a"), dela("b")], 0)).toBe("b");
  });

  test("última é minha e ainda há não lidas: marca a última do outro lado", () => {
    expect(pickReadTarget([dela("a"), dela("b"), minha("c")], 8)).toBe("b");
  });

  test("só minhas e contador preso: marca a minha, que só zera o contador", () => {
    expect(pickReadTarget([minha("a")], 3)).toBe("a");
  });

  test("última é minha e nada pendente: não marca", () => {
    expect(pickReadTarget([dela("a"), minha("b")], 0)).toBeUndefined();
  });

  test("conversa vazia: não marca", () => {
    expect(pickReadTarget([], 2)).toBeUndefined();
  });
});
