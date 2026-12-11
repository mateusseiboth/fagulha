/**
 * Mensagens de efeito que rodam na tela. Como no Dino (`ContentItemStore.insert_message`), vale para
 * a enviada e a recebida. Só a recente: efeito entregue offline ao abrir o app já passou.
 */
import type { DinoEvent } from "@core/dino/dinoContent";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

export const EFFECT_FRESH_MS = 2 * 60_000;

export interface EffectToPlay {
  event: DinoEvent;
  /** Recebido: o /attention traz a janela para frente. */
  incoming: boolean;
}

export const effectsToPlay = (messages: readonly ChatMessage[], now: number): EffectToPlay[] =>
  messages.flatMap((m) =>
    m.content.kind === "event" && now - m.timestamp < EFFECT_FRESH_MS
      ? [{ event: m.content.event, incoming: m.direction === "in" }]
      : [],
  );
