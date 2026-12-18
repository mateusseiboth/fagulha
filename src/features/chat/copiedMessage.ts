/** Mensagem do chat da empresa como ela vai para a área de transferência (quem, quando e o texto). */
import type { ChatContent } from "@core/chat/chatContent";
import { formatCopiedMessages, type CopiedMessage } from "@core/chat/copiedMessages";
import { isRetracted } from "@core/chat/messageReactions";
import { previewOf } from "@core/chat/preview";
import type { ChatMessage, Direction } from "@core/xmpp/stanzas/message";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { displayNameOf } from "@features/xmpp/storeSink";

const findMyName = () => {
  const { nick, username } = useAccountStore.getState().saved;
  return nick || username;
};

const SENDER_BY_DIRECTION: Record<Direction, (message: ChatMessage) => string> = {
  out: findMyName,
  in: (m) => (m.type === "groupchat" ? (m.senderName ?? "") : displayNameOf(m.from)),
};

const readText = (content: ChatContent) =>
  content.kind === "text" ? content.text : previewOf(content);

const readMessageText = (message: ChatMessage) =>
  isRetracted(useChatStore.getState().retractions, message)
    ? "Mensagem apagada"
    : readText(message.content);

export const toCopiedMessage = (message: ChatMessage): CopiedMessage => ({
  timestamp: message.timestamp,
  sender: SENDER_BY_DIRECTION[message.direction](message),
  text: readMessageText(message),
});

/** Uma mensagem só sai como texto; várias levam "[hora, data] Nome:" em cada linha. */
export const buildCopiedText = (messages: readonly ChatMessage[]) =>
  messages.length === 1
    ? readMessageText(messages[0]!)
    : formatCopiedMessages(messages.map(toCopiedMessage));
