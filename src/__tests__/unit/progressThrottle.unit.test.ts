/**
 * Progresso de transferência: o IBB avança a cada bloco de 4 KB (centenas por segundo). A tela
 * só precisa de uma atualização a cada 100 ms, e o fim sempre aparece. Relógio falso.
 */
import { describe, expect, test } from "bun:test";
import { createProgressThrottle } from "@core/transfer/progressThrottle";

describe("createProgressThrottle", () => {
  test("publica no máximo a cada intervalo e sempre o valor final", () => {
    let now = 0;
    const publicados: number[] = [];
    const report = createProgressThrottle({
      total: 1000,
      intervalMs: 100,
      now: () => now,
      publish: (v) => publicados.push(v),
    });

    report(10);
    now = 50;
    report(20);
    now = 120;
    report(30);
    now = 130;
    report(1000);

    expect(publicados).toEqual([10, 30, 1000]);
  });
});
