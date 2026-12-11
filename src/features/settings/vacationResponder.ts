/** Responde a mensagem de férias para quem mandou mensagem direta (regra em `@core/presence/vacationPolicy`). */
import { shouldReplyVacation } from "@core/presence/vacationPolicy";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { useChatStore } from "@stores/useChatStore";
import { useSettingsStore } from "@stores/useSettingsStore";
import { getSession } from "@features/xmpp/xmppRuntime";

const lastReplied = new Map<string, number>();

const reply = async (message: ChatMessage, text: string) => {
  lastReplied.set(message.conversationId, Date.now());
  const sent = await getSession()?.sendMessage({
    conversationId: message.conversationId,
    kind: "direct",
    content: { kind: "text", text },
  });
  if (sent) useChatStore.getState().addMessages([sent]);
};

export const answerVacation = (messages: readonly ChatMessage[]) => {
  const { enabled, text } = useSettingsStore.getState().vacation;
  messages
    .filter((message) =>
      shouldReplyVacation({
        message,
        enabled,
        text,
        lastRepliedAt: lastReplied.get(message.conversationId),
        now: Date.now(),
      }),
    )
    .forEach(
      (message) =>
        void reply(message, text.trim()).catch((e: unknown) => console.error("[FÉRIAS]", e)),
    );
};
