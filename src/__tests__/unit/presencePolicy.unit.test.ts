/**
 * Presença publicada: escolha manual do usuário + ociosidade do sistema (teclado/mouse do PC
 * inteiro, não só da janela). Regra pura. Sem rede e sem relógio real.
 */
import { describe, expect, test } from "bun:test";
import {
  AUTO_AWAY_AFTER_SECONDS,
  AUTO_AWAY_OPTIONS,
  isAvailableOnProviders,
  resolvePresence,
} from "@core/presence/presencePolicy";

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

describe("tempo até ausente configurável", () => {
  test("usa o tempo escolhido nas configurações", () => {
    const base = { manual: { show: "online" as const }, now: AGORA, awayAfterSeconds: 600 };
    expect(resolvePresence({ ...base, idleSeconds: 599 }).show).toBe("online");
    expect(resolvePresence({ ...base, idleSeconds: 600 }).show).toBe("away");
  });

  test("Nunca (0) não marca ausente sozinho", () => {
    expect(
      resolvePresence({
        manual: { show: "online" },
        idleSeconds: 99_999,
        now: AGORA,
        awayAfterSeconds: 0,
      }).show,
    ).toBe("online");
  });
});

describe("opções do tempo até ausente", () => {
  test("começa em 2 minutos e tem Nunca", () => {
    expect(AUTO_AWAY_OPTIONS.find((o) => o.seconds === AUTO_AWAY_AFTER_SECONDS)?.label).toBe(
      "2 minutos",
    );
    expect(AUTO_AWAY_OPTIONS.at(-1)).toEqual({ seconds: 0, label: "Nunca" });
  });
});

describe("WhatsApp e Telegram só mostram online quando disponível", () => {
  test("disponível e livre para conversar aparecem online", () => {
    expect(isAvailableOnProviders({ show: "online", auto: false })).toBe(true);
    expect(isAvailableOnProviders({ show: "chat", auto: false })).toBe(true);
  });

  test("ausente, ausente por muito tempo e ocupado nunca aparecem online", () => {
    expect(isAvailableOnProviders({ show: "away", auto: false })).toBe(false);
    expect(isAvailableOnProviders({ show: "xa", auto: false })).toBe(false);
    expect(isAvailableOnProviders({ show: "dnd", auto: false })).toBe(false);
  });

  test("ausente automático por ociosidade também tira o online", () => {
    const ocioso = resolvePresence({ manual: { show: "online" }, idleSeconds: 600, now: AGORA });
    expect(isAvailableOnProviders(ocioso)).toBe(false);
  });
});
