/**
 * Botões de WhatsApp e Telegram na barra lateral: começam escondidos e Ctrl+B alterna.
 * Store zustand direto, sem tela.
 */
import { beforeEach, describe, expect, test } from "bun:test";
import { useUiStore } from "@stores/useUiStore";

const ui = () => useUiStore.getState();

beforeEach(() => useUiStore.setState({ provider: "xmpp", externalVisible: false }));

describe("WhatsApp e Telegram na barra", () => {
  test("começam escondidos e alternam", () => {
    expect(ui().externalVisible).toBe(false);
    ui().toggleExternal();
    expect(ui().externalVisible).toBe(true);
    ui().toggleExternal();
    expect(ui().externalVisible).toBe(false);
  });

  test("esconder estando no WhatsApp volta para o chat da empresa", () => {
    ui().toggleExternal();
    ui().setProvider("whatsapp");
    ui().toggleExternal();
    expect(ui().provider).toBe("xmpp");
  });

  test("abrir o WhatsApp (clique na notificação) mostra os botões", () => {
    ui().setProvider("telegram");
    expect(ui().externalVisible).toBe(true);
  });
});
