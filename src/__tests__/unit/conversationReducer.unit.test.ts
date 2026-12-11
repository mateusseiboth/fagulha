/**
 * Estado das conversas: inserir mensagem sem duplicar (a mesma chega por carbon, MAM e eco da
 * sala), manter ordem por horário, contar não lidas e montar a lista lateral. Puro, sem React.
 */
import { describe, expect, test } from "bun:test";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import {
  insertMessages,
  markConversationRead,
  sortConversations,
  type ConversationState,
  compactForStorage,
  trimConversation,
} from "@core/chat/conversationReducer";

const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: "m",
  conversationId: "ana@q",
  from: "ana@q/d",
  direction: "in",
  type: "chat",
  timestamp: 1000,
  content: { kind: "text", text: "x" },
  encrypted: false,
  ...over,
});

const vazio: ConversationState = { conversations: {}, messages: {} };

describe("insertMessages", () => {
  test("cria a conversa, conta não lida e guarda a última mensagem", () => {
    const s = insertMessages(vazio, [msg({ id: "1", timestamp: 10 })], { activeId: undefined });
    expect(s.conversations["ana@q"]).toMatchObject({
      id: "ana@q",
      kind: "direct",
      unread: 1,
      lastTimestamp: 10,
    });
    expect(s.messages["ana@q"]?.map((m) => m.id)).toEqual(["1"]);
  });

  test("mesma mensagem por carbon e por MAM entra uma vez só, e o id do servidor é aproveitado", () => {
    const a = insertMessages(vazio, [msg({ id: "1" })], { activeId: undefined });
    const b = insertMessages(a, [msg({ id: "1", serverId: "srv-1" })], { activeId: undefined });
    expect(b.messages["ana@q"]).toHaveLength(1);
    expect(b.messages["ana@q"]?.[0]?.serverId).toBe("srv-1");
    expect(b.conversations["ana@q"]?.unread).toBe(1);
  });

  test("histórico antigo entra na ordem certa e não conta como não lida", () => {
    const a = insertMessages(vazio, [msg({ id: "novo", timestamp: 50 })], { activeId: undefined });
    const b = insertMessages(a, [msg({ id: "velho", timestamp: 5 })], {
      activeId: undefined,
      fromHistory: true,
    });
    expect(b.messages["ana@q"]?.map((m) => m.id)).toEqual(["velho", "novo"]);
    expect(b.conversations["ana@q"]?.unread).toBe(1);
    expect(b.conversations["ana@q"]?.lastTimestamp).toBe(50);
  });

  test("conversa aberta na tela não acumula não lida, nem mensagem minha", () => {
    const a = insertMessages(vazio, [msg({ id: "1" })], { activeId: "ana@q" });
    const b = insertMessages(vazio, [msg({ id: "2", direction: "out" })], { activeId: undefined });
    expect(a.conversations["ana@q"]?.unread).toBe(0);
    expect(b.conversations["ana@q"]?.unread).toBe(0);
  });

  test("mensagem de sala cria conversa do tipo grupo", () => {
    const s = insertMessages(
      vazio,
      [msg({ conversationId: "dev@conference.q", type: "groupchat" })],
      { activeId: undefined },
    );
    expect(s.conversations["dev@conference.q"]?.kind).toBe("group");
  });
});

describe("markConversationRead e sortConversations", () => {
  test("zera não lidas e ordena da mais recente para a mais antiga", () => {
    const s = insertMessages(
      vazio,
      [
        msg({ id: "1", conversationId: "a@q", timestamp: 1 }),
        msg({ id: "2", conversationId: "b@q", timestamp: 2 }),
      ],
      { activeId: undefined },
    );
    expect(sortConversations(s.conversations).map((c) => c.id)).toEqual(["b@q", "a@q"]);
    expect(markConversationRead(s, "a@q").conversations["a@q"]?.unread).toBe(0);
  });
});

describe("compactForStorage", () => {
  test("figurinha inline não vai inteira para o armazenamento local, só o que a prévia usa", () => {
    const s = insertMessages(
      vazio,
      [
        msg({
          id: "1",
          content: {
            kind: "sticker",
            sticker: { source: "inline", mime: "image/png", data: "A".repeat(500_000) },
          },
        }),
      ],
      { activeId: undefined },
    );
    const compacto = compactForStorage(s.conversations);
    expect(JSON.stringify(compacto).length).toBeLessThan(1000);
    expect(compacto["ana@q"]?.lastMessage?.content.kind).toBe("sticker");
  });
});

describe("trimConversation", () => {
  test("conversa que saiu da tela fica só com as últimas N mensagens (memória)", () => {
    const muitas = Array.from({ length: 10 }, (_, i) => msg({ id: `m${i}`, timestamp: i }));
    const s = trimConversation(insertMessages(vazio, muitas, { activeId: undefined }), "ana@q", 3);
    expect(s.messages["ana@q"]?.map((m) => m.id)).toEqual(["m7", "m8", "m9"]);
    expect(s.conversations["ana@q"]?.lastMessage?.id).toBe("m9");
  });
});

describe("lida em outro lugar (Dino, celular)", () => {
  const fora = { activeId: undefined };
  const recebida = (id: string, timestamp: number) => msg({ id, direction: "in", timestamp });
  const minha = (id: string, timestamp: number) =>
    msg({ id, direction: "out", from: "eu@q/dino", timestamp });

  test("mensagem minha mais nova zera: se eu respondi, li", () => {
    const comNaoLidas = insertMessages(vazio, [recebida("a", 10), recebida("b", 20)], fora);
    const respondida = insertMessages(comNaoLidas, [minha("c", 30)], {
      ...fora,
      fromHistory: true,
    });
    expect(respondida.conversations["ana@q"]?.unread).toBe(0);
  });

  test("recebida mais antiga que a minha resposta não conta (offline entregue depois)", () => {
    const comResposta = insertMessages(vazio, [minha("c", 30)], { ...fora, fromHistory: true });
    const offline = insertMessages(comResposta, [recebida("a", 10), recebida("b", 20)], fora);
    expect(offline.conversations["ana@q"]?.unread).toBe(0);
  });

  test("recebida depois da minha resposta conta", () => {
    const comResposta = insertMessages(vazio, [minha("c", 30)], fora);
    const nova = insertMessages(comResposta, [recebida("d", 40)], fora);
    expect(nova.conversations["ana@q"]?.unread).toBe(1);
  });

  test("abrir a conversa vale até a última: reentrega mais antiga não volta a contar", () => {
    const lida = markConversationRead(insertMessages(vazio, [recebida("a", 10)], fora), "ana@q");
    const reentregue = insertMessages(lida, [recebida("z", 5)], fora);
    expect(reentregue.conversations["ana@q"]?.unread).toBe(0);
  });
});
