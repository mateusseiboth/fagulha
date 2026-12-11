/**
 * Cadeado: quando o envio sai cifrado (`dinoenc:v2`) e quando sai aberto (Spark e outros).
 * Regra pura sobre a escolha do usuário e o cliente de cada recurso do contato. Sem rede.
 */
import { describe, expect, test } from "bun:test";
import {
  detectClientFamily,
  groupRecipientsByEncryption,
  resolveEncryption,
  primaryClient,
} from "@core/encryption/encryptionPolicy";

describe("detectClientFamily", () => {
  test.each([
    [{ capsNode: "https://dino.im" }, "dino"],
    [{ versionName: "Dino" }, "dino"],
    [{ capsNode: "https://github.com/mateusseiboth/fagulha" }, "fagulha"],
    [{ versionName: "Spark" }, "spark"],
    [{ capsNode: "http://www.igniterealtime.org/projects/smack" }, "spark"],
    [{ capsNode: "http://conversations.im" }, "other"],
    [{}, "other"],
  ] as const)("%o é %s", (info, family) => {
    expect(detectClientFamily(info)).toBe(family);
  });
});

describe("resolveEncryption", () => {
  test("escolha manual vence sempre", () => {
    expect(resolveEncryption({ lock: "encrypted", kind: "direct", clients: ["spark"] })).toBe(true);
    expect(resolveEncryption({ lock: "plain", kind: "direct", clients: ["dino"] })).toBe(false);
  });

  test("automático: contato só com Dino ou Fagulha recebe cifrado", () => {
    expect(resolveEncryption({ lock: "auto", kind: "direct", clients: ["dino", "fagulha"] })).toBe(
      true,
    );
  });

  test("automático: basta um recurso que não decifra para ir aberto", () => {
    // A mensagem para o JID sem recurso chega em TODAS as sessões do contato.
    expect(resolveEncryption({ lock: "auto", kind: "direct", clients: ["dino", "spark"] })).toBe(
      false,
    );
  });

  test("automático: cliente desconhecido vai aberto", () => {
    expect(resolveEncryption({ lock: "auto", kind: "direct", clients: [] })).toBe(false);
    expect(resolveEncryption({ lock: "auto", kind: "direct", clients: ["other"] })).toBe(false);
  });

  test("automático em grupo vai aberto: a sala pode ter gente no Spark", () => {
    expect(resolveEncryption({ lock: "auto", kind: "group", clients: ["dino"] })).toBe(false);
  });
});

describe("groupRecipientsByEncryption", () => {
  test("mensagem em massa vira dois envios: cifrado e aberto", () => {
    const grupos = groupRecipientsByEncryption([
      { jid: "ana@q", clients: ["dino"] },
      { jid: "bia@q", clients: ["spark"] },
      { jid: "caio@q", clients: ["fagulha"] },
      { jid: "duda@q", clients: [] },
    ]);
    expect(grupos).toEqual({ encrypted: ["ana@q", "caio@q"], plain: ["bia@q", "duda@q"] });
  });
});

describe("primaryClient", () => {
  test("mostra o mais completo; desconhecido não tem selo", () => {
    expect(primaryClient(["spark", "dino"])).toBe("dino");
    expect(primaryClient(["dino", "fagulha", "spark"])).toBe("fagulha");
    expect(primaryClient(["spark"])).toBe("spark");
    expect(primaryClient(["other"])).toBeUndefined();
    expect(primaryClient([])).toBeUndefined();
  });
});
