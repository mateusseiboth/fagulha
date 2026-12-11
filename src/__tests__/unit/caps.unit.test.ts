/**
 * Entity caps (XEP-0115): o hash que outros clientes usam para descobrir que o recurso é o Fagulha.
 * Vetor oficial do exemplo simples da especificação.
 */
import { describe, expect, test } from "bun:test";
import { computeCapsVer, FAGULHA_DISCO } from "@core/xmpp/caps";

describe("computeCapsVer", () => {
  test("bate com o exemplo da XEP-0115", async () => {
    const ver = await computeCapsVer({
      identities: [{ category: "client", type: "pc", name: "Exodus 0.9.1" }],
      features: [
        "http://jabber.org/protocol/disco#info",
        "http://jabber.org/protocol/disco#items",
        "http://jabber.org/protocol/muc",
        "http://jabber.org/protocol/caps",
      ],
    });
    expect(ver).toBe("QgayPKawpkPSDYmwT/WM94uAlu0=");
  });

  test("o Fagulha anuncia o que o Dino precisa para responder e marcar leitura", () => {
    expect(FAGULHA_DISCO.features).toEqual(
      expect.arrayContaining([
        "urn:xmpp:reply:0",
        "urn:xmpp:chat-markers:0",
        "urn:xmpp:receipts",
        "urn:xmpp:idle:1",
      ]),
    );
  });
});
