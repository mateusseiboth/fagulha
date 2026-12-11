/**
 * Alvo do clique na notificação: o Rust devolve o texto sem interpretar e a tela abre a conversa.
 * Puro, sem Tauri.
 */
import { describe, expect, test } from "bun:test";
import { buildNotificationTarget, parseNotificationTarget } from "@core/chat/notificationTarget";

describe("alvo da notificação", () => {
  test("ida e volta para o chat da empresa, com o tipo da conversa", () => {
    const alvo = buildNotificationTarget({ provider: "xmpp", id: "ana@q", kind: "direct" });
    expect(parseNotificationTarget(alvo)).toEqual({
      provider: "xmpp",
      id: "ana@q",
      kind: "direct",
    });
  });

  test("ida e volta para WhatsApp e Telegram", () => {
    const alvo = buildNotificationTarget({ provider: "whatsapp", id: "5567999@s.whatsapp.net" });
    expect(parseNotificationTarget(alvo)).toEqual({
      provider: "whatsapp",
      id: "5567999@s.whatsapp.net",
    });
  });

  test.each([["lixo"], ['{"provider":"icq","id":"x"}'], ['{"provider":"xmpp"}'], [""]])(
    "texto inválido não abre nada: %s",
    (texto) => {
      expect(parseNotificationTarget(texto)).toBeUndefined();
    },
  );
});
