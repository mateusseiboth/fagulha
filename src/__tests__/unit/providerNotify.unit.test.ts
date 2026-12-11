/**
 * Quando uma mensagem do WhatsApp/Telegram vira notificação. Puro, sem sidecar.
 */
import { describe, expect, test } from "bun:test";
import { shouldNotifyProviderMessage } from "@core/sidecar/providerNotify";

const base = {
  fromMe: false,
  muted: false,
  archived: false,
  externalVisible: true,
  onScreen: false,
};

describe("shouldNotifyProviderMessage", () => {
  test("mensagem recebida com os botões à mostra notifica", () => {
    expect(shouldNotifyProviderMessage(base)).toBe(true);
  });

  test.each([
    ["minha", { fromMe: true }],
    ["silenciada", { muted: true }],
    ["arquivada", { archived: true }],
    ["WhatsApp/Telegram escondidos (Ctrl+B)", { externalVisible: false }],
    ["conversa aberta na tela", { onScreen: true }],
  ])("não notifica: %s", (_, over) => {
    expect(shouldNotifyProviderMessage({ ...base, ...over })).toBe(false);
  });
});
