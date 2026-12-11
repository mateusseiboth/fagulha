/**
 * Quando a tela principal fica de pé. Reconexão (o Openfire derruba a conexão ociosa) não pode
 * voltar para o login: a janela inteira era desmontada e montada de novo, e a tela piscava.
 */
import { describe, expect, test } from "bun:test";
import { shouldShowShell } from "@core/chat/shellVisibility";

describe("shouldShowShell", () => {
  test("online e reconectando mostram a tela principal", () => {
    expect(shouldShowShell({ status: "online", me: "eu@q" })).toBe(true);
    expect(shouldShowShell({ status: "reconnecting", me: "eu@q" })).toBe(true);
  });

  test("conectando depois de já ter entrado continua na tela principal", () => {
    expect(shouldShowShell({ status: "connecting", me: "eu@q" })).toBe(true);
  });

  test("primeiro login, saída e erro mostram o login", () => {
    expect(shouldShowShell({ status: "connecting" })).toBe(false);
    expect(shouldShowShell({ status: "offline", me: "eu@q" })).toBe(false);
    expect(shouldShowShell({ status: "error" })).toBe(false);
  });
});
