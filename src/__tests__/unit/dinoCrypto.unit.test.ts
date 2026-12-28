/**
 * Criptografia do Dino custom (`dinoenc:v2` AES-256-CBC e o legado `dinoenc:v1` XOR).
 * Os vetores foram gerados pelo `openssl enc -aes-256-cbc` com a chave pública de exemplo:
 * se estes testes passam, o Fagulha lê o que o Dino manda e o Dino lê o que o Fagulha manda.
 */
import { describe, expect, test } from "bun:test";
import { decryptDinoText, encryptDinoText, isDinoEncrypted } from "@core/dino/dinoCrypto";

const IV_FIXO = Uint8Array.from({ length: 16 }, (_, i) => i);

const VETORES_OPENSSL = [
  { plain: "oi", body: "dinoenc:v2:AAECAwQFBgcICQoLDA0ODx+yiIkIfCAuE8ZU2vWMvKk=" },
  {
    plain: "Olá, Fagulha! 🔥\n```ts\nconst a = 1;\n```",
    body: "dinoenc:v2:AAECAwQFBgcICQoLDA0ODyg2Ql3Law59flvsw0AOMZLQcGcJS3CZbZwwt0utWRm3YoFPQ+i4Tt0pErwKbcuSsg==",
  },
  {
    plain: "dinoevt:v2:attention",
    body: "dinoenc:v2:AAECAwQFBgcICQoLDA0OD5sKnwXSki6/L2irZZiYk9gETNePNyTed0IS2byXVkYc",
  },
];

describe("decryptDinoText", () => {
  test.each(VETORES_OPENSSL)("decifra o que o Dino cifrou: $plain", async ({ plain, body }) => {
    expect(await decryptDinoText(body)).toBe(plain);
  });

  test("decifra o legado dinoenc:v1 (XOR)", async () => {
    expect(await decryptDinoText("dinoenc:v1:090da4d44c1e50")).toBe("olá v1");
  });

  test("texto sem prefixo volta intacto", async () => {
    expect(await decryptDinoText("mensagem do Spark")).toBe("mensagem do Spark");
  });

  test("payload corrompido volta intacto, igual ao Dino", async () => {
    expect(await decryptDinoText("dinoenc:v2:lixo")).toBe("dinoenc:v2:lixo");
    expect(await decryptDinoText("dinoenc:v2:")).toBe("dinoenc:v2:");
  });

  test("padding inválido volta intacto", async () => {
    // Inverter o último byte do IV muda o último byte decifrado, que é justamente o padding.
    const payload = Uint8Array.from(
      atob(VETORES_OPENSSL[0]!.body.slice("dinoenc:v2:".length)),
      (c) => c.charCodeAt(0),
    );
    payload[15] = payload[15]! ^ 0xff;
    const adulterado = "dinoenc:v2:" + btoa(String.fromCharCode(...payload));
    expect(await decryptDinoText(adulterado)).toBe(adulterado);
  });
});

describe("encryptDinoText", () => {
  test.each(VETORES_OPENSSL)(
    "com o mesmo IV gera o mesmo corpo do openssl: $plain",
    async ({ plain, body }) => {
      expect(await encryptDinoText(plain, IV_FIXO)).toBe(body);
    },
  );

  test("sem IV informado, cada envio sai diferente e decifra igual", async () => {
    const a = await encryptDinoText("mesmo texto");
    const b = await encryptDinoText("mesmo texto");
    expect(a).not.toBe(b);
    expect(await decryptDinoText(a)).toBe("mesmo texto");
    expect(await decryptDinoText(b)).toBe("mesmo texto");
  });
});

describe("isDinoEncrypted", () => {
  test("reconhece v1 e v2", () => {
    expect(isDinoEncrypted("dinoenc:v2:abc")).toBe(true);
    expect(isDinoEncrypted("dinoenc:v1:abc")).toBe(true);
    expect(isDinoEncrypted("dinoencv2")).toBe(false);
  });
});
