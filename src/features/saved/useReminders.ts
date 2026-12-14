/** Toca os lembretes vencidos: na abertura do app (os que venceram com ele fechado) e a cada 30 s. */
import { useEffect } from "react";
import { previewOf } from "@core/chat/preview";
import { useSavedStore, type Reminder } from "@stores/useSavedStore";
import { notifyMessage } from "@features/notifications/notifyMessage";
import { displayNameOf } from "@features/xmpp/storeSink";

const CHECK_MS = 30_000;

const ring = ({ message }: Reminder) =>
  void notifyMessage({
    sender: `Lembrete: ${displayNameOf(message.conversationId)}`,
    preview: previewOf(message.content),
    target: {
      provider: "xmpp",
      id: message.conversationId,
      kind: message.type === "groupchat" ? "group" : "direct",
    },
  });

export const useReminders = () =>
  useEffect(() => {
    const tick = () => useSavedStore.getState().takeDue(Date.now()).forEach(ring);
    tick();
    const timer = window.setInterval(tick, CHECK_MS);
    return () => window.clearInterval(timer);
  }, []);
