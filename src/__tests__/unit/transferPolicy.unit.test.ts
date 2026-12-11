/**
 * Regras de arquivo: aceite automático, ordem de recursos para oferecer, prévia na lista e
 * tamanho legível. Puro.
 */
import { describe, expect, test } from "bun:test";
import { previewOf } from "@core/chat/preview";
import {
  AUTO_ACCEPT_MAX_BYTES,
  formatBytes,
  orderResourcesForFiles,
  shouldAutoAccept,
  whereToKeepSent,
} from "@core/transfer/transferPolicy";

describe("shouldAutoAccept", () => {
  test("aceita sozinho, de qualquer um (pedido do dono do app)", () => {
    expect(shouldAutoAccept({ size: 1_000_000 })).toBe(true);
    expect(shouldAutoAccept({ size: AUTO_ACCEPT_MAX_BYTES })).toBe(true);
  });
  test("acima do teto de segurança recusa: o arquivo fica inteiro na memória até gravar", () => {
    expect(shouldAutoAccept({ size: AUTO_ACCEPT_MAX_BYTES + 1 })).toBe(false);
  });
});

describe("orderResourcesForFiles", () => {
  test("Fagulha, Dino, Spark e depois o resto; offline fica de fora", () => {
    expect(
      orderResourcesForFiles("ana@q", {
        celular: { show: "away" },
        spark: { show: "online", capsNode: "http://www.igniterealtime.org/projects/smack" },
        dino: { show: "dnd", capsNode: "https://dino.im" },
        velho: { show: "offline", capsNode: "https://dino.im" },
      }),
    ).toEqual(["ana@q/dino", "ana@q/spark", "ana@q/celular"]);
  });
});

describe("textos", () => {
  test("prévia de arquivo e tamanho legível", () => {
    expect(
      previewOf({
        kind: "file",
        transferId: "s",
        name: "nota.pdf",
        size: 10,
        mime: "application/pdf",
      }),
    ).toBe("📎 nota.pdf");
    expect(formatBytes(900)).toBe("900 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5 MB");
  });
});

describe("whereToKeepSent", () => {
  test("arrastado ou escolhido no seletor: só o caminho original, sem cópia", () => {
    expect(whereToKeepSent({ path: "/home/m/setup.exe" })).toBe("original");
  });
  test("colado da área de transferência: não existe arquivo, então cria", () => {
    expect(whereToKeepSent({})).toBe("copy");
  });
});
