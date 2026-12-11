/**
 * Status das minhas mensagens (✓ enviado, ✓✓ entregue, ✓✓ lido). "Lido" vale para a mensagem
 * marcada E para todas as minhas anteriores (XEP-0333). Puro.
 */
import { describe, expect, test } from "bun:test";
import { applyMarker, statusOf, type MarkerState } from "@core/chat/messageStatus";

const minhas = [{ id: "a" }, { id: "b" }, { id: "c" }];
const vazio: MarkerState = {};

describe("statusOf", () => {
  test("sem marcador é enviado", () => {
    expect(statusOf(minhas, vazio["ana@q"], "a")).toBe("sent");
  });

  test("recebido marca só a própria", () => {
    const s = applyMarker(vazio, { conversationId: "ana@q", id: "b", marker: "received" });
    expect(statusOf(minhas, s["ana@q"], "b")).toBe("received");
    expect(statusOf(minhas, s["ana@q"], "a")).toBe("sent");
  });

  test("lido vale para ela e para as anteriores, não para as depois", () => {
    const s = applyMarker(vazio, { conversationId: "ana@q", id: "b", marker: "displayed" });
    expect(["a", "b", "c"].map((id) => statusOf(minhas, s["ana@q"], id))).toEqual([
      "displayed",
      "displayed",
      "sent",
    ]);
  });

  test("marcador mais antigo não desfaz um lido mais novo", () => {
    const s1 = applyMarker(vazio, { conversationId: "ana@q", id: "c", marker: "displayed" });
    const s2 = applyMarker(s1, { conversationId: "ana@q", id: "a", marker: "displayed" }, minhas);
    expect(statusOf(minhas, s2["ana@q"], "b")).toBe("displayed");
  });
});

describe("leitura implícita", () => {
  test("se o contato respondeu depois, a minha mensagem foi vista (o histórico do servidor não guarda o 'lido')", () => {
    const conversa = [
      { id: "a", direction: "out" as const },
      { id: "b", direction: "in" as const },
      { id: "c", direction: "out" as const },
    ];
    expect(statusOf(conversa, undefined, "a")).toBe("displayed");
    expect(statusOf(conversa, undefined, "c")).toBe("sent");
  });
});
