/**
 * Cadeado: quando o envio sai cifrado (`dinoenc:v2`) e quando sai aberto (Spark e outros).
 * Regra pura sobre a escolha do usuário e o cliente de cada recurso do contato. Sem rede.
 */
import { describe, expect, test } from "bun:test";
import {
  detectClientFamily,
  groupRecipientsByEncryption,
  isCryptoUser,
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

const MARCOS = "marcos@example.com";
const ENTRE_NOS = { me: MARCOS, peer: "camila@example.com" };

describe("resolveEncryption", () => {
  test("escolha manual vence sempre", () => {
    expect(
      resolveEncryption({ lock: "encrypted", kind: "direct", clients: ["spark"], ...ENTRE_NOS }),
    ).toBe(true);
    expect(
      resolveEncryption({ lock: "plain", kind: "direct", clients: ["dino"], ...ENTRE_NOS }),
    ).toBe(false);
  });

  test("automático: contato só com Dino ou Fagulha recebe cifrado", () => {
    expect(
      resolveEncryption({
        lock: "auto",
        kind: "direct",
        clients: ["dino", "fagulha"],
        ...ENTRE_NOS,
      }),
    ).toBe(true);
  });

  test("automático: basta um recurso que não decifra para ir aberto", () => {
    // A mensagem para o JID sem recurso chega em TODAS as sessões do contato.
    expect(
      resolveEncryption({ lock: "auto", kind: "direct", clients: ["dino", "spark"], ...ENTRE_NOS }),
    ).toBe(false);
  });

  test("automático: cliente desconhecido vai aberto", () => {
    expect(resolveEncryption({ lock: "auto", kind: "direct", clients: [], ...ENTRE_NOS })).toBe(
      false,
    );
    expect(
      resolveEncryption({ lock: "auto", kind: "direct", clients: ["other"], ...ENTRE_NOS }),
    ).toBe(false);
  });

  test("automático em grupo vai aberto: a sala pode ter gente no Spark", () => {
    expect(
      resolveEncryption({ lock: "auto", kind: "group", clients: ["dino"], ...ENTRE_NOS }),
    ).toBe(false);
  });
});

describe("criptografia só para os usuários da lista restrita", () => {
  test("só quem está na lista usa o cadeado; recurso e maiúscula não importam", () => {
    expect(isCryptoUser("Marcos@example.com/Fagulha")).toBe(true);
    expect(isCryptoUser("veronica@example.com")).toBe(true);
    expect(isCryptoUser("camila@example.com")).toBe(true);
    expect(isCryptoUser("valentina@example.com")).toBe(false);
    expect(isCryptoUser("marcos@outro.com.br")).toBe(false);
  });

  test("os demais nunca cifram, nem com cadeado fechado guardado", () => {
    expect(
      resolveEncryption({
        lock: "encrypted",
        kind: "direct",
        clients: ["fagulha"],
        me: "ana@example.com",
        peer: MARCOS,
      }),
    ).toBe(false);
  });

  test("automático cifra só entre quem está na lista", () => {
    const auto = { lock: "auto", kind: "direct", clients: ["fagulha"], me: MARCOS } as const;
    expect(resolveEncryption({ ...auto, peer: "veronica@example.com" })).toBe(true);
    expect(resolveEncryption({ ...auto, peer: "ana@example.com" })).toBe(false);
  });

  test("quem está na lista ainda pode forçar o cadeado com qualquer um", () => {
    expect(
      resolveEncryption({
        lock: "encrypted",
        kind: "direct",
        clients: ["spark"],
        me: MARCOS,
        peer: "ana@example.com",
      }),
    ).toBe(true);
  });
});

describe("groupRecipientsByEncryption", () => {
  test("mensagem em massa vira dois envios: cifrado e aberto", () => {
    const grupos = groupRecipientsByEncryption(
      [
        { jid: "camila@example.com", clients: ["dino"] },
        { jid: "bia@q", clients: ["spark"] },
        { jid: "veronica@example.com", clients: ["fagulha"] },
        { jid: "duda@q", clients: [] },
        { jid: "ana@example.com", clients: ["fagulha"] },
      ],
      MARCOS,
    );
    expect(grupos).toEqual({
      encrypted: ["camila@example.com", "veronica@example.com"],
      plain: ["bia@q", "duda@q", "ana@example.com"],
    });
  });

  test("quem não usa criptografia manda tudo aberto", () => {
    const grupos = groupRecipientsByEncryption(
      [{ jid: MARCOS, clients: ["fagulha"] }],
      "ana@example.com",
    );
    expect(grupos).toEqual({ encrypted: [], plain: [MARCOS] });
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
