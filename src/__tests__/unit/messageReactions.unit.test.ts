/**
 * Reações (XEP-0444) e apagar mensagem (XEP-0424): stanza que sai, leitura do que chega (direto,
 * carbon, MAM, sala) e o estado que decide o que a tela mostra. XML e funções puras.
 */
import { describe, expect, test } from "bun:test";
import { parse } from "ltx";
import {
  actorOf,
  applyReaction,
  applyRetraction,
  isRetractable,
  isRetracted,
  myEmojis,
  referenceIdOf,
  summarizeReactions,
  toggleEmoji,
} from "@core/chat/messageReactions";
import {
  buildReactions,
  buildRetraction,
  parseIncomingMessage,
  type ChatMessage,
} from "@core/xmpp/stanzas/message";

const EU = "marcos@q";
const ctx = { me: EU, now: () => 5000, nickIn: () => "marcos" };

const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: "m1",
  conversationId: "ana@q",
  from: "ana@q/d",
  direction: "in",
  type: "chat",
  timestamp: 1000,
  content: { kind: "text", text: "oi" },
  encrypted: false,
  ...over,
});

describe("buildReactions", () => {
  test("lista completa das minhas reações, guardada no servidor", () => {
    const el = buildReactions({
      id: "r1",
      to: "ana@q",
      type: "chat",
      targetId: "m1",
      emojis: ["👍", "❤️"],
    });
    const reactions = el.getChild("reactions", "urn:xmpp:reactions:0");
    expect(reactions?.attrs.id).toBe("m1");
    expect(reactions?.getChildren("reaction").map((r) => r.text())).toEqual(["👍", "❤️"]);
    expect(el.getChild("store", "urn:xmpp:hints")).toBeDefined();
    expect(el.getChild("body")).toBeUndefined();
  });
});

describe("buildRetraction", () => {
  test("retract com aviso para quem não entende (o Spark mostra o aviso)", () => {
    const el = buildRetraction({ id: "x1", to: "sala@c", type: "groupchat", targetId: "srv-9" });
    expect(el.attrs).toMatchObject({ to: "sala@c", type: "groupchat" });
    expect(el.getChild("retract", "urn:xmpp:message-retract:1")?.attrs.id).toBe("srv-9");
    expect(el.getChild("fallback", "urn:xmpp:fallback:0")?.attrs.for).toBe(
      "urn:xmpp:message-retract:1",
    );
    expect(el.getChildText("body")).toBe("Mensagem apagada.");
  });
});

describe("parseIncomingMessage com reação e apagar", () => {
  test("reação direta do contato", async () => {
    const el = parse(
      `<message from="ana@q/d" to="${EU}" type="chat"><reactions xmlns="urn:xmpp:reactions:0" id="m1"><reaction>👍</reaction></reactions></message>`,
    );
    expect(await parseIncomingMessage(el, ctx)).toEqual({
      kind: "reaction",
      reaction: {
        conversationId: "ana@q",
        targetId: "m1",
        actor: "peer",
        emojis: ["👍"],
        timestamp: 5000,
      },
    });
  });

  test("apagar vence o corpo de aviso: não vira mensagem", async () => {
    const el = parse(
      `<message from="ana@q/d" type="chat"><retract xmlns="urn:xmpp:message-retract:1" id="m1"/><body>Mensagem apagada.</body></message>`,
    );
    const parsed = await parseIncomingMessage(el, ctx);
    expect(parsed).toMatchObject({
      kind: "retraction",
      retraction: { conversationId: "ana@q", targetId: "m1", actor: "peer" },
    });
  });

  test("na sala o autor é o apelido; o meu apelido sou eu", async () => {
    const dela = parse(
      `<message from="sala@c/ana" type="groupchat"><reactions xmlns="urn:xmpp:reactions:0" id="s1"><reaction>😂</reaction></reactions></message>`,
    );
    const minha = parse(
      `<message from="sala@c/marcos" type="groupchat"><reactions xmlns="urn:xmpp:reactions:0" id="s1"/></message>`,
    );
    expect(await parseIncomingMessage(dela, ctx)).toMatchObject({
      reaction: { conversationId: "sala@c", actor: "sala@c/ana", emojis: ["😂"] },
    });
    expect(await parseIncomingMessage(minha, ctx)).toMatchObject({
      reaction: { actor: "me", emojis: [] },
    });
  });

  test("carbon da minha reação em outro aparelho e reação vinda do MAM", async () => {
    const carbon = parse(
      `<message from="${EU}" to="${EU}/f"><sent xmlns="urn:xmpp:carbons:2"><forwarded xmlns="urn:xmpp:forward:0"><message from="${EU}/cel" to="ana@q" type="chat"><reactions xmlns="urn:xmpp:reactions:0" id="m1"><reaction>❤️</reaction></reactions></message></forwarded></sent></message>`,
    );
    const mam = parse(
      `<message to="${EU}"><result xmlns="urn:xmpp:mam:2" queryid="q" id="a1"><forwarded xmlns="urn:xmpp:forward:0"><delay xmlns="urn:xmpp:delay" stamp="1970-01-01T00:00:03Z"/><message from="ana@q/d" to="${EU}" type="chat"><retract xmlns="urn:xmpp:message-retract:1" id="m1"/><body>Mensagem apagada.</body></message></forwarded></result></message>`,
    );
    expect(await parseIncomingMessage(carbon, ctx)).toMatchObject({
      reaction: { conversationId: "ana@q", actor: "me", emojis: ["❤️"] },
    });
    expect(await parseIncomingMessage(mam, ctx)).toMatchObject({
      retraction: { conversationId: "ana@q", targetId: "m1", timestamp: 3000 },
    });
  });
});

describe("estado das reações", () => {
  const evento = (over: object) => ({
    conversationId: "ana@q",
    targetId: "m1",
    actor: "peer",
    emojis: ["👍"],
    timestamp: 10,
    ...over,
  });

  test("a lista nova de cada pessoa troca a anterior; a mais antiga (histórico) não volta", () => {
    const s1 = applyReaction({}, evento({}));
    const s2 = applyReaction(s1, evento({ emojis: ["❤️"], timestamp: 20 }));
    const s3 = applyReaction(s2, evento({ emojis: ["😮"], timestamp: 15 }));
    expect(summarizeReactions(s3, msg({}))).toEqual([
      { emoji: "❤️", count: 1, mine: false, actors: ["peer"] },
    ]);
  });

  test("agrupa por emoji, conta e marca o meu; sala acha pelo id da sala", () => {
    const sala = msg({ id: "local", serverId: "s1", type: "groupchat", conversationId: "sala@c" });
    const base = { conversationId: "sala@c", targetId: "s1", timestamp: 1 };
    const s = [
      { ...base, actor: "sala@c/ana", emojis: ["👍"] },
      { ...base, actor: "me", emojis: ["👍", "😂"] },
    ].reduce(applyReaction, {});
    expect(summarizeReactions(s, sala)).toEqual([
      { emoji: "👍", count: 2, mine: true, actors: ["sala@c/ana", "me"] },
      { emoji: "😂", count: 1, mine: true, actors: ["me"] },
    ]);
    expect(myEmojis(s, sala)).toEqual(["👍", "😂"]);
  });

  test("toggleEmoji liga e desliga", () => {
    expect(toggleEmoji(["👍"], "❤️")).toEqual(["👍", "❤️"]);
    expect(toggleEmoji(["👍", "❤️"], "👍")).toEqual(["❤️"]);
  });

  test("id de referência: na sala o da sala, na direta o da stanza", () => {
    expect(referenceIdOf(msg({ serverId: "s" }))).toBe("m1");
    expect(referenceIdOf(msg({ type: "groupchat", serverId: "s" }))).toBe("s");
  });
});

describe("apagar", () => {
  test("só o autor apaga: o contato não apaga a minha", () => {
    const minha = msg({ direction: "out", from: EU });
    const dele = applyRetraction(
      {},
      { conversationId: "ana@q", targetId: "m1", actor: "peer", timestamp: 1 },
    );
    const meu = applyRetraction(
      {},
      { conversationId: "ana@q", targetId: "m1", actor: "me", timestamp: 1 },
    );
    expect(isRetracted(dele, minha)).toBe(false);
    expect(isRetracted(meu, minha)).toBe(true);
    expect(actorOf(minha)).toBe("me");
  });

  test("apago só o que é meu e não é arquivo", () => {
    expect(isRetractable(msg({ direction: "out" }))).toBe(true);
    expect(isRetractable(msg({}))).toBe(false);
    expect(
      isRetractable(
        msg({
          direction: "out",
          content: { kind: "file", transferId: "f", name: "a.txt", size: 1, mime: "text/plain" },
        }),
      ),
    ).toBe(false);
  });
});
