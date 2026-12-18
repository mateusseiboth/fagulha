/**
 * Banco de mensagens deste computador: é ele a fonte da conversa, e o servidor (MAM) só
 * sincroniza. O Openfire perde mensagem (corpo acima de 64 KB, mensagem do Spark que nunca chega
 * ao arquivo); o que passou por aqui uma vez fica.
 *
 * Puro: o que entra, como a mesma mensagem vista duas vezes se junta e como o índice da busca
 * (que já guardava o texto decifrado) vira o ponto de partida.
 */
import type { IndexedMessage } from "@core/search/messageIndex";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

export interface StoredMessage {
  /** `conversa|id`: a correção tem id próprio e fica numa linha à parte, como chegou. */
  key: string;
  conversationId: string;
  timestamp: number;
  message: ChatMessage;
}

/**
 * Arquivo tem banco próprio (`fileHistory`): depende da transferência guardada lá para ser desenhado.
 * O histórico importado do Spark entra aqui como qualquer outra mensagem.
 */
const KEPT_ELSEWHERE: Partial<Record<ChatMessage["content"]["kind"], true>> = { file: true };

export const isStorable = (message: ChatMessage) => !KEPT_ELSEWHERE[message.content.kind];

export const storedKeyOf = (conversationId: string, id: string) => `${conversationId}|${id}`;

export const toStored = (message: ChatMessage): StoredMessage => ({
  key: storedKeyOf(message.conversationId, message.id),
  conversationId: message.conversationId,
  timestamp: message.timestamp,
  message,
});

/** A mesma mensagem ao vivo e depois pelo MAM: a do MAM completa (id do servidor, arquivada em). */
export const mergeStored = (
  existing: StoredMessage | undefined,
  incoming: StoredMessage,
): StoredMessage =>
  existing ? { ...incoming, message: { ...existing.message, ...incoming.message } } : incoming;

/** Figurinha no índice da busca está sem os bytes: não serve para desenhar. */
const SEEDABLE: Partial<Record<ChatMessage["content"]["kind"], true>> = {
  text: true,
  poll: true,
};

/**
 * Linha do índice da busca como mensagem do banco. O índice guarda a original com o texto da
 * edição mais nova; a linha vira a original já corrigida.
 */
export const fromIndexed = (entry: IndexedMessage): StoredMessage | undefined => {
  if (!SEEDABLE[entry.message.content.kind] || !isStorable(entry.message)) return undefined;
  const { replaces: _replaces, ...message } = entry.message;
  return toStored({ ...message, ...(entry.corrected ? { editedAt: entry.textAt } : {}) });
};
