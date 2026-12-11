/**
 * Encaminhar mensagens: a etiqueta "Encaminhada de Fulano" vai no corpo como fallback (XEP-0428),
 * que o Spark mostra e o Fagulha esconde, e o original vai num elemento nosso. Puro, sem rede.
 */
import { describe, expect, test } from "bun:test";
import { parse } from "ltx";
import {
  buildForwardFallback,
  forwardRefOf,
  isForwardable,
  pickForForward,
} from "@core/chat/forward";
import {
  buildOutgoingMessage,
  parseIncomingMessage,
  type ChatMessage,
} from "@core/xmpp/stanzas/message";

const EU = "marcos@example.com";

const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: "m",
  conversationId: "camila@q",
  from: "camila@q/fagulha",
  direction: "in",
  type: "chat",
  timestamp: 1,
  content: { kind: "text", text: "oi" },
  encrypted: false,
  ...over,
});

describe("forwardRefOf", () => {
  const nameOf = (jid: string) => ({ "camila@q": "Camila", [EU]: "Marcos" })[jid] ?? jid;

  test("recebida: quem mandou", () => {
    expect(forwardRefOf(msg({}), { me: EU, nameOf })).toEqual({ jid: "camila@q", name: "Camila" });
  });

  test("minha: eu", () => {
    expect(
      forwardRefOf(msg({ direction: "out", from: `${EU}/fagulha` }), { me: EU, nameOf }),
    ).toEqual({
      jid: EU,
      name: "Marcos",
    });
  });

  test("da sala: o apelido de quem falou", () => {
    const daSala = msg({
      type: "groupchat",
      conversationId: "dev@sala",
      from: "dev@sala/Ana",
      senderName: "Ana",
    });
    expect(forwardRefOf(daSala, { me: EU, nameOf })).toEqual({ jid: "dev@sala/Ana", name: "Ana" });
  });

  test("já encaminhada mantém quem escreveu de verdade", () => {
    const original = { jid: "bia@q", name: "Bia" };
    expect(forwardRefOf(msg({ forwardedFrom: original }), { me: EU, nameOf })).toEqual(original);
  });
});

describe("o que dá para encaminhar", () => {
  test("texto e figurinha sim; efeito e arquivo não", () => {
    expect(isForwardable(msg({}))).toBe(true);
    expect(
      isForwardable(
        msg({
          content: {
            kind: "sticker",
            sticker: { source: "inline", mime: "image/png", data: "AA==" },
          },
        }),
      ),
    ).toBe(true);
    expect(isForwardable(msg({ content: { kind: "event", event: "party" } }))).toBe(false);
    expect(
      isForwardable(
        msg({
          content: {
            kind: "file",
            transferId: "t",
            name: "a.pdf",
            size: 1,
            mime: "application/pdf",
          },
        }),
      ),
    ).toBe(false);
  });

  test("as escolhidas vão na ordem da conversa, sem as que não dá", () => {
    const lista = [
      msg({ id: "b", timestamp: 2 }),
      msg({ id: "a", timestamp: 1 }),
      msg({ id: "e", timestamp: 3, content: { kind: "event", event: "space" } }),
    ];
    expect(pickForForward(lista, new Set(["b", "a", "e"])).map((m) => m.id)).toEqual(["a", "b"]);
  });
});

describe("stanza", () => {
  const header = buildForwardFallback("Camila");

  test("o Spark lê a etiqueta no corpo; o original vai no elemento nosso", () => {
    const el = buildOutgoingMessage({
      id: "x",
      to: "bia@q",
      type: "chat",
      body: `${header}oi`,
      forward: { jid: "camila@q", name: "Camila", fallbackLength: [...header].length },
    });
    expect(el.getChildText("body")).toBe("Encaminhada de Camila:\noi");
    expect(el.getChild("forwarded-from", "urn:fagulha:forward:0")?.attrs).toMatchObject({
      jid: "camila@q",
      name: "Camila",
    });
  });

  test("o Fagulha esconde a etiqueta e marca a mensagem como encaminhada", async () => {
    const el = parse(
      `<message from="bia@q/fagulha" to="${EU}" type="chat" id="f1"><body>${header}oi</body>` +
        `<forwarded-from xmlns="urn:fagulha:forward:0" jid="camila@q" name="Camila"/>` +
        `<fallback xmlns="urn:xmpp:fallback:0" for="urn:fagulha:forward:0"><body start="0" end="${[...header].length}"/></fallback></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      message: {
        content: { kind: "text", text: "oi" },
        forwardedFrom: { jid: "camila@q", name: "Camila" },
      },
    });
  });
});
