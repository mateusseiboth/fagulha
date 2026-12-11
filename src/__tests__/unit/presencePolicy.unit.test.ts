/**
 * Presença publicada: escolha manual do usuário + ociosidade do sistema (teclado/mouse do PC
 * inteiro, não só da janela). Regra pura. Sem rede e sem relógio real.
 */
import { describe, expect, test } from "bun:test";
import { AUTO_AWAY_AFTER_SECONDS, resolvePresence } from "@core/presence/presencePolicy";

const AGORA = Date.UTC(2026, 11, 11, 15, 0, 0);

describe("resolvePresence", () => {
  test("disponível e ativo publica disponível", () => {
    expect(
      resolvePresence({
        manual: { show: "online", status: "No escritório" },
        idleSeconds: 5,
        now: AGORA,
      }),
    ).toEqual({
      show: "online",
      status: "No escritório",
      auto: false,
    });
  });

  test("2 minutos sem usar o PC vira ausente, com o instante em que ficou ocioso", () => {
    expect(
      resolvePresence({
        manual: { show: "online" },
        idleSeconds: AUTO_AWAY_AFTER_SECONDS,
        now: AGORA,
      }),
    ).toEqual({
      show: "away",
      auto: true,
      idleSince: new Date(AGORA - AUTO_AWAY_AFTER_SECONDS * 1000).toISOString(),
    });
  });

  test("um segundo antes do limite continua disponível", () => {
    expect(
      resolvePresence({
        manual: { show: "online" },
        idleSeconds: AUTO_AWAY_AFTER_SECONDS - 1,
        now: AGORA,
      }).show,
    ).toBe("online");
  });

  test("ausente automático mantém a mensagem de status do usuário", () => {
    expect(
      resolvePresence({
        manual: { show: "online", status: "Codando" },
        idleSeconds: 600,
        now: AGORA,
      }).status,
    ).toBe("Codando");
  });

  test.each(["dnd", "away", "xa"] as const)("%s manual nunca é trocado pelo automático", (show) => {
    expect(
      resolvePresence({ manual: { show, status: "x" }, idleSeconds: 9999, now: AGORA }),
    ).toEqual({
      show,
      status: "x",
      auto: false,
    });
  });

  test("voltou a usar o PC: volta ao manual sozinho", () => {
    expect(resolvePresence({ manual: { show: "online" }, idleSeconds: 0, now: AGORA })).toEqual({
      show: "online",
      auto: false,
    });
  });
});
