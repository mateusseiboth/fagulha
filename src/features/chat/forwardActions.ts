/**
 * Encaminha as mensagens escolhidas para cada destino, na ordem da conversa. Cada uma sai como
 * mensagem nova com "Encaminhada de Fulano" e segue o cadeado da conversa de destino.
 */
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { forwardRefOf } from "@core/chat/forward";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { OfflineError } from "@features/chat/useSendMessage";
import { displayNameOf } from "@features/xmpp/storeSink";
import { getSession } from "@features/xmpp/xmppRuntime";

export interface ForwardDestination {
  id: string;
  kind: ConversationKind;
}

const sendOne = async (message: ChatMessage, destination: ForwardDestination) => {
  const session = getSession();
  if (!session) throw new OfflineError();
  const content = message.content;
  // Arquivo e enquete não se encaminham (a seleção já tira); o guarda só estreita o tipo.
  if (content.kind === "file" || content.kind === "poll") return;
  const me = useAccountStore.getState().me ?? "";
  const sent = await session.sendMessage({
    conversationId: destination.id,
    kind: destination.kind,
    content,
    forwardedFrom: forwardRefOf(message, { me, nameOf: displayNameOf }),
  });
  useChatStore.getState().addMessages([sent]);
};

export const forwardMessages = async (
  messages: readonly ChatMessage[],
  destinations: readonly ForwardDestination[],
) => {
  for (const destination of destinations) {
    for (const message of messages) await sendOne(message, destination);
  }
};
