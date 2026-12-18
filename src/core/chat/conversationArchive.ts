/**
 * Conversas arquivadas (chat da empresa): saem da lista até chegar mensagem nova, como no WhatsApp
 * Web. Fica guardado QUANDO arquivou: o histórico relido (MAM) traz mensagens antigas e elas não
 * podem desarquivar. Correção de mensagem antiga também não. Abrir a conversa também não: só
 * mandar ou receber mensagem nova.
 */
import type { ChatMessage } from "@core/xmpp/stanzas/message";

/** Conversa -> instante em que foi arquivada. */
export type ArchivedState = Record<string, number>;

export const archiveConversation = (
  archived: ArchivedState,
  id: string,
  at: number,
): ArchivedState => ({ ...archived, [id]: at });

export const unarchiveConversation = (archived: ArchivedState, id: string): ArchivedState => {
  const { [id]: _gone, ...others } = archived;
  return others;
};

const isNewerThanArchive = (archived: ArchivedState, message: ChatMessage) =>
  !message.replaces && message.timestamp > (archived[message.conversationId] ?? Infinity);

/** Conversas que receberam mensagem depois de arquivadas voltam para a lista. */
export const releaseArchived = (
  archived: ArchivedState,
  messages: readonly ChatMessage[],
): ArchivedState => {
  const released = new Set(
    messages.filter((m) => isNewerThanArchive(archived, m)).map((m) => m.conversationId),
  );
  if (released.size === 0) return archived;
  return Object.fromEntries(Object.entries(archived).filter(([id]) => !released.has(id)));
};
