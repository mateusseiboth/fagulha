/**
 * Stanzas de mensagem: montagem do envio (cadeado, resposta com fallback igual ao Dino, massa
 * por XEP-0033, alerta) e leitura do que chega (direto, carbons, MAM, sala, alerta, digitando).
 * XML puro, sem conexão.
 */
import { describe, expect, test } from "bun:test";
import { parse } from "ltx";
import { encryptDinoText } from "@core/dino/dinoCrypto";
import {
  buildMulticastMessage,
  buildOutgoingMessage,
  buildReplyFallback,
  parseIncomingMessage,
} from "@core/xmpp/stanzas/message";

const EU = "marcos@example.com";

describe("buildReplyFallback", () => {
  test("cita cada linha com '> ' e termina com quebra, igual ao Dino", () => {
    expect(buildReplyFallback("linha 1\nlinha 2")).toBe("> linha 1\n> linha 2\n");
  });
});

describe("buildOutgoingMessage", () => {
  test("mensagem direta com id, corpo, markable e pedido de recibo", () => {
    const el = buildOutgoingMessage({ id: "m1", to: "ana@q", type: "chat", body: "oi" });
    expect(el.attrs).toMatchObject({ id: "m1", to: "ana@q", type: "chat" });
    expect(el.getChildText("body")).toBe("oi");
    expect(el.getChild("origin-id", "urn:xmpp:sid:0")?.attrs.id).toBe("m1");
    expect(el.getChild("markable", "urn:xmpp:chat-markers:0")).toBeDefined();
    expect(el.getChild("request", "urn:xmpp:receipts")).toBeDefined();
  });

  test("resposta leva reply (XEP-0461) e o fallback em caracteres, mesmo com corpo cifrado", () => {
    const el = buildOutgoingMessage({
      id: "m2",
      to: "ana@q",
      type: "chat",
      body: "dinoenc:v2:xyz",
      reply: { to: "ana@q/dino", id: "orig-1", fallbackLength: 7 },
    });
    expect(el.getChild("reply", "urn:xmpp:reply:0")?.attrs).toMatchObject({
      to: "ana@q/dino",
      id: "orig-1",
    });
    const fallback = el.getChild("fallback", "urn:xmpp:fallback:0");
    expect(fallback?.attrs.for).toBe("urn:xmpp:reply:0");
    expect(fallback?.getChild("body")?.attrs).toMatchObject({ start: "0", end: "7" });
  });
});

describe("buildMulticastMessage", () => {
  test("XEP-0033 para o servidor com cópia oculta para cada destinatário", () => {
    const el = buildMulticastMessage({
      id: "mm",
      server: "example.com",
      recipients: ["a@q", "b@q"],
      body: "aviso",
    });
    expect(el.attrs.to).toBe("example.com");
    const addresses =
      el.getChild("addresses", "http://jabber.org/protocol/address")?.getChildren("address") ?? [];
    expect(addresses.map((a) => [a.attrs.type, a.attrs.jid])).toEqual([
      ["bcc", "a@q"],
      ["bcc", "b@q"],
    ]);
    expect(el.getChildText("body")).toBe("aviso");
  });
});

describe("parseIncomingMessage", () => {
  test("mensagem direta cifrada pelo Dino", async () => {
    const body = await encryptDinoText("olá");
    const el = parse(
      `<message from="ana@q/dino" to="${EU}/fag" type="chat" id="x1"><body>${body}</body></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      kind: "message",
      message: {
        id: "x1",
        conversationId: "ana@q",
        from: "ana@q/dino",
        direction: "in",
        type: "chat",
        encrypted: true,
        content: { kind: "text", text: "olá" },
      },
    });
  });

  test("resposta: tira o fallback do texto decifrado e guarda a referência", async () => {
    const plain = "> pergunta\nresposta";
    const body = await encryptDinoText(plain);
    const el = parse(
      `<message from="ana@q/d" type="chat" id="x2"><body>${body}</body>` +
        `<reply xmlns="urn:xmpp:reply:0" to="${EU}/fag" id="orig"/>` +
        `<fallback xmlns="urn:xmpp:fallback:0" for="urn:xmpp:reply:0"><body start="0" end="11"/></fallback></message>`,
    );
    const parsed = await parseIncomingMessage(el, { me: EU });
    expect(parsed).toMatchObject({
      message: {
        content: { kind: "text", text: "resposta" },
        replyTo: { id: "orig", quote: "pergunta" },
      },
    });
  });

  test("carbon enviado por mim em outro aparelho entra como saída na conversa do destinatário", async () => {
    const el = parse(
      `<message from="${EU}" to="${EU}/fag" type="chat"><sent xmlns="urn:xmpp:carbons:2">` +
        `<forwarded xmlns="urn:xmpp:forward:0"><message xmlns="jabber:client" from="${EU}/dino" to="ana@q" type="chat" id="c1"><body>oi</body></message></forwarded>` +
        `</sent></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      message: {
        id: "c1",
        conversationId: "ana@q",
        direction: "out",
        content: { kind: "text", text: "oi" },
      },
    });
  });

  test("carbon de fora da minha conta é ignorado (spoofing)", async () => {
    const el = parse(
      `<message from="intruso@q" to="${EU}/fag"><received xmlns="urn:xmpp:carbons:2">` +
        `<forwarded xmlns="urn:xmpp:forward:0"><message xmlns="jabber:client" from="ana@q/d" to="${EU}" type="chat" id="c2"><body>falso</body></message></forwarded>` +
        `</received></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toEqual({ kind: "ignored" });
  });

  test("resultado do MAM traz horário do delay e o id do servidor", async () => {
    const el = parse(
      `<message from="${EU}" to="${EU}/fag"><result xmlns="urn:xmpp:mam:2" queryid="q1" id="srv-9">` +
        `<forwarded xmlns="urn:xmpp:forward:0"><delay xmlns="urn:xmpp:delay" stamp="2026-12-10T12:00:00Z"/>` +
        `<message xmlns="jabber:client" from="ana@q/d" to="${EU}" type="chat" id="h1"><body>antiga</body></message></forwarded>` +
        `</result></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      kind: "message",
      queryId: "q1",
      message: {
        id: "h1",
        serverId: "srv-9",
        timestamp: Date.parse("2026-12-10T12:00:00Z"),
        content: { text: "antiga" },
      },
    });
  });

  test("sala: conversa é a sala e o remetente é o apelido", async () => {
    const el = parse(
      `<message from="dev@conference.q/Bia" type="groupchat" id="g1"><body>bom dia</body>` +
        `<stanza-id xmlns="urn:xmpp:sid:0" by="dev@conference.q" id="room-77"/></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      message: {
        conversationId: "dev@conference.q",
        senderName: "Bia",
        type: "groupchat",
        serverId: "room-77",
      },
    });
  });

  test("headline é alerta", async () => {
    const el = parse(
      `<message from="example.com" type="headline"><subject>Manutenção</subject><body>Servidor reinicia às 18h</body></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      kind: "alert",
      alert: {
        from: "example.com",
        subject: "Manutenção",
        text: "Servidor reinicia às 18h",
      },
    });
  });

  test("digitando sem corpo vira estado de chat", async () => {
    const el = parse(
      `<message from="ana@q/d" type="chat"><composing xmlns="http://jabber.org/protocol/chatstates"/></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toEqual({
      kind: "chatState",
      from: "ana@q",
      state: "composing",
    });
  });

  test("recibo de leitura (chat marker displayed)", async () => {
    const el = parse(
      `<message from="ana@q/d" type="chat"><displayed xmlns="urn:xmpp:chat-markers:0" id="m1"/></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toEqual({
      kind: "marker",
      conversationId: "ana@q",
      mine: false,
      id: "m1",
      marker: "displayed",
    });
  });

  test("erro de entrega", async () => {
    const el = parse(
      `<message from="ana@q" type="error" id="m9"><error type="cancel"><service-unavailable xmlns="urn:ietf:params:xml:ns:xmpp-stanzas"/></error></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toEqual({
      kind: "error",
      id: "m9",
      from: "ana@q",
      condition: "service-unavailable",
    });
  });
});

describe("buzz do Spark (XEP-0224)", () => {
  test("attention sem corpo vira o evento de atenção", async () => {
    const el = parse(
      `<message from="bia@q/Spark" id="bz"><attention xmlns="urn:xmpp:attention:0"/></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      kind: "message",
      message: {
        conversationId: "bia@q",
        direction: "in",
        content: { kind: "event", event: "attention" },
      },
    });
  });

  test("envio leva o elemento do Spark; sem corpo quando não há corpo", () => {
    const el = buildOutgoingMessage({ id: "a1", to: "bia@q", type: "chat", attention: true });
    expect(el.getChild("attention", "urn:xmpp:attention:0")).toBeDefined();
    expect(el.getChild("body")).toBeUndefined();
  });
});

describe("confirmações", () => {
  test("recibo do Spark (XEP-0184) conta como entregue", async () => {
    const el = parse(
      `<message from="bia@q/Spark" id="r"><received xmlns="urn:xmpp:receipts" id="m7"/></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toEqual({
      kind: "marker",
      conversationId: "bia@q",
      mine: false,
      id: "m7",
      marker: "received",
    });
  });

  test("li pelo Dino em outro aparelho: o carbon do meu marcador marca a conversa como lida aqui", async () => {
    const el = parse(
      `<message from="${EU}" to="${EU}/fag"><sent xmlns="urn:xmpp:carbons:2"><forwarded xmlns="urn:xmpp:forward:0">` +
        `<message xmlns="jabber:client" from="${EU}/dino" to="ana@q/d" type="chat"><displayed xmlns="urn:xmpp:chat-markers:0" id="x9"/></message>` +
        `</forwarded></sent></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toEqual({
      kind: "marker",
      conversationId: "ana@q",
      mine: true,
      id: "x9",
      marker: "displayed",
    });
  });

  test("marcador que o contato mandou para o meu outro aparelho também vale aqui", async () => {
    const el = parse(
      `<message from="${EU}" to="${EU}/fag"><received xmlns="urn:xmpp:carbons:2"><forwarded xmlns="urn:xmpp:forward:0">` +
        `<message xmlns="jabber:client" from="ana@q/d" to="${EU}/dino" type="chat"><displayed xmlns="urn:xmpp:chat-markers:0" id="x8"/></message>` +
        `</forwarded></received></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toEqual({
      kind: "marker",
      conversationId: "ana@q",
      mine: false,
      id: "x8",
      marker: "displayed",
    });
  });
});

describe("horário de mensagem entregue depois", () => {
  test("no MAM, o carimbo original da mensagem (offline) vale mais que o do arquivo", async () => {
    const el = parse(
      `<message from="${EU}" to="${EU}/fag"><result xmlns="urn:xmpp:mam:2" queryid="q" id="s1"><forwarded xmlns="urn:xmpp:forward:0">` +
        `<delay xmlns="urn:xmpp:delay" stamp="2026-12-11T15:36:45Z"/>` +
        `<message xmlns="jabber:client" from="camila@q/d" to="${EU}" type="chat" id="o1"><body>4</body><delay xmlns="urn:xmpp:delay" stamp="2026-12-11T15:21:45Z" from="q"/></message>` +
        `</forwarded></result></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      message: { timestamp: Date.parse("2026-12-11T15:21:45Z") },
    });
  });
});

describe("hora de arquivamento", () => {
  test("mensagem do MAM guarda quando o servidor arquivou (serve para pular rajadas)", async () => {
    const el = parse(
      `<message from="${EU}" to="${EU}/fag"><result xmlns="urn:xmpp:mam:2" queryid="q" id="s1"><forwarded xmlns="urn:xmpp:forward:0">` +
        `<delay xmlns="urn:xmpp:delay" stamp="2026-12-11T15:36:45Z"/>` +
        `<message xmlns="jabber:client" from="camila@q/d" to="${EU}" type="chat" id="o1"><body>4</body><delay xmlns="urn:xmpp:delay" stamp="2026-12-11T15:21:45Z"/></message>` +
        `</forwarded></result></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({
      message: { archivedAt: Date.parse("2026-12-11T15:36:45Z") },
    });
  });
});
