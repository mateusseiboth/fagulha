/**
 * Endereço do WebSocket do XMPP: `ws://` na rede da empresa, `wss://` por fora (túnel da
 * Cloudflare). O que o usuário digita vira um endereço que o xmpp.js aceita. Puro.
 */
import { describe, expect, test } from "bun:test";
import { normalizeServiceAddress } from "@core/xmpp/serviceAddress";

describe("normalizeServiceAddress", () => {
  test("ws e wss completos ficam como estão", () => {
    expect(normalizeServiceAddress("ws://192.0.2.20:7070/ws/")).toBe("ws://192.0.2.20:7070/ws/");
    expect(normalizeServiceAddress("wss://chat.empresa.com.br/ws/")).toBe(
      "wss://chat.empresa.com.br/ws/",
    );
  });

  test("sem caminho ganha o /ws/ do Openfire", () => {
    expect(normalizeServiceAddress("wss://chat.empresa.com.br")).toBe(
      "wss://chat.empresa.com.br/ws/",
    );
    expect(normalizeServiceAddress("ws://192.0.2.20:7070/")).toBe("ws://192.0.2.20:7070/ws/");
  });

  test("http e https viram ws e wss", () => {
    expect(normalizeServiceAddress("https://chat.empresa.com.br/ws/")).toBe(
      "wss://chat.empresa.com.br/ws/",
    );
    expect(normalizeServiceAddress("http://192.0.2.20:7070")).toBe("ws://192.0.2.20:7070/ws/");
  });

  test("só o nome do host vai por wss", () => {
    expect(normalizeServiceAddress("  chat.empresa.com.br  ")).toBe(
      "wss://chat.empresa.com.br/ws/",
    );
  });

  test("vazio ou protocolo que não é de WebSocket é recusado", () => {
    expect(normalizeServiceAddress("")).toBeUndefined();
    expect(normalizeServiceAddress("   ")).toBeUndefined();
    expect(normalizeServiceAddress("ftp://chat.empresa.com.br")).toBeUndefined();
    expect(normalizeServiceAddress("wss://")).toBeUndefined();
  });
});
