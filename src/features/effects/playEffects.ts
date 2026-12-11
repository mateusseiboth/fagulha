/** Roda na tela os efeitos das mensagens que acabaram de entrar na conversa (enviadas ou recebidas). */
import { effectsToPlay } from "@core/effects/effectsToPlay";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { platform } from "@lib/platform";
import { useEffectsStore } from "@stores/useEffectsStore";

export const playEffects = (messages: readonly ChatMessage[]) =>
  effectsToPlay(messages, Date.now()).forEach(({ event, incoming }) => {
    useEffectsStore.getState().play(event);
    if (incoming && event === "attention") void platform.bringToFront();
  });
