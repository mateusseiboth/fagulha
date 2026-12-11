/**
 * Quais mensagens de efeito (/party, /space, /attention) rodam na tela. Como no Dino: enviada ou
 * recebida, toda mensagem de efeito que entra na conversa roda. Puro, sem tela.
 */
import { describe, expect, test } from "bun:test";
import { effectsToPlay } from "@core/effects/effectsToPlay";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

const AGORA = 1_000_000_000;

const evento = (over: Partial<ChatMessage>): ChatMessage => ({
  id: "e",
  conversationId: "ana@q",
  from: "ana@q/d",
  direction: "in",
  type: "chat",
  timestamp: AGORA,
  content: { kind: "event", event: "party" },
  encrypted: false,
  ...over,
});

describe("effectsToPlay", () => {
  test("enviado e recebido rodam; só o recebido traz a janela", () => {
    expect(
      effectsToPlay(
        [evento({ direction: "out" }), evento({ content: { kind: "event", event: "space" } })],
        AGORA,
      ),
    ).toEqual([
      { event: "party", incoming: false },
      { event: "space", incoming: true },
    ]);
  });

  test("efeito antigo (offline entregue ao abrir o app) não roda", () => {
    expect(effectsToPlay([evento({ timestamp: AGORA - 3 * 60_000 })], AGORA)).toEqual([]);
  });

  test("mensagem comum não é efeito", () => {
    expect(effectsToPlay([evento({ content: { kind: "text", text: "/party" } })], AGORA)).toEqual(
      [],
    );
  });
});
