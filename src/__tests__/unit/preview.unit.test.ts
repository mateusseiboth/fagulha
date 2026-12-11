/** Prévia de uma linha (lista lateral e notificação) e rótulos de presença. */
import { describe, expect, test } from "bun:test";
import { describeLoginError, formatListTime, previewOf, PRESENCE_LABEL } from "@core/chat/preview";

describe("previewOf", () => {
  test("texto vira uma linha só, sem bloco de código cru", () => {
    expect(previewOf({ kind: "text", text: "olha\n```ts\nconst a = 1\n```" })).toBe(
      "olha [código]",
    );
  });
  test("figurinha e efeitos", () => {
    expect(
      previewOf({ kind: "sticker", sticker: { source: "inline", mime: "image/png", data: "x" } }),
    ).toBe("Figurinha");
    expect(previewOf({ kind: "event", event: "attention" })).toBe("Chamou sua atenção");
    expect(previewOf({ kind: "event", event: "party" })).toBe("Mandou uma festa");
  });
});

describe("rótulos", () => {
  test("presença em português", () => {
    expect(PRESENCE_LABEL.dnd).toBe("Ocupado");
    expect(PRESENCE_LABEL.offline).toBe("Offline");
  });

  test("erro de login vira texto de tela", () => {
    expect(describeLoginError({ condition: "not-authorized" })).toBe(
      "Usuário ou senha incorretos.",
    );
    expect(describeLoginError({ name: "InsecureLoginError" })).toBe(
      "O servidor não oferece login seguro. Fale com o suporte.",
    );
    expect(describeLoginError({})).toBe(
      "Não foi possível conectar. Confira o endereço do servidor e a rede.",
    );
  });
});

describe("formatListTime", () => {
  const agora = new Date(2026, 11, 11, 15, 30).getTime();
  test("hoje mostra a hora, ontem diz ontem, antes mostra a data", () => {
    expect(formatListTime(new Date(2026, 11, 11, 9, 5).getTime(), agora)).toBe("09:05");
    expect(formatListTime(new Date(2026, 11, 10, 22, 0).getTime(), agora)).toBe("Ontem");
    expect(formatListTime(new Date(2026, 10, 3, 8, 0).getTime(), agora)).toBe("03/11");
  });
});
