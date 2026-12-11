/**
 * Avisa "li" (XEP-0333) a última mensagem recebida da conversa aberta, só com a janela em foco.
 * Uma vez por mensagem: o marcador "lido" vale para todas as anteriores.
 */
import { useEffect, useRef } from "react";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { useChatStore } from "@stores/useChatStore";
import { getSession } from "@features/xmpp/xmppRuntime";

const lastIncoming = (messages: ChatMessage[] | undefined) =>
  messages?.findLast((m) => m.direction === "in" && m.content.kind !== "file");

export const useMarkDisplayed = (conversationId: string) => {
  const last = useChatStore((s) => lastIncoming(s.messages[conversationId]));
  const sent = useRef<string | undefined>(undefined);

  useEffect(() => {
    const mark = () => {
      if (!last || sent.current === last.id || !document.hasFocus()) return;
      sent.current = last.id;
      void getSession()?.markDisplayed(last);
    };
    mark();
    window.addEventListener("focus", mark);
    return () => window.removeEventListener("focus", mark);
  }, [last]);
};
