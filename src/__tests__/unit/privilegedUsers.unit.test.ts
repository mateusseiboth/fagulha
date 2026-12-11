/**
 * Recursos só para os usuários da lista restrita: criptografia, WhatsApp e Telegram. Uma lista só. Puro.
 */
import { describe, expect, test } from "bun:test";
import { canUseProvider, isPrivilegedUser } from "@core/access/privilegedUsers";

const MARCOS = "marcos@example.com";
const VALENTINA = "valentina@example.com";

describe("isPrivilegedUser", () => {
  test("os três, sem importar recurso e maiúscula", () => {
    expect(isPrivilegedUser("Camila@example.com/Fagulha")).toBe(true);
    expect(isPrivilegedUser("veronica@example.com")).toBe(true);
    expect(isPrivilegedUser(MARCOS)).toBe(true);
    expect(isPrivilegedUser(VALENTINA)).toBe(false);
    expect(isPrivilegedUser("")).toBe(false);
  });
});

describe("canUseProvider", () => {
  test("WhatsApp e Telegram só para os três", () => {
    expect(canUseProvider("whatsapp", MARCOS)).toBe(true);
    expect(canUseProvider("telegram", MARCOS)).toBe(true);
    expect(canUseProvider("whatsapp", VALENTINA)).toBe(false);
    expect(canUseProvider("telegram", VALENTINA)).toBe(false);
  });
});
