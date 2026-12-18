/**
 * Histórico importado do Spark fica só neste computador: o servidor não aceita mensagem antiga no
 * arquivo (MAM). Uma chave por conta e conversa; importar de novo junta pelo id, não duplica.
 */
import { createStore, get, set } from "idb-keyval";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

const store = createStore("fagulha-spark", "conversations");

const keyOf = (account: string, conversationId: string) => `${account}|${conversationId}`;

export const listSparkMessages = async (account: string, conversationId: string) =>
  (await get<ChatMessage[]>(keyOf(account, conversationId), store)) ?? [];

const groupByConversation = (messages: readonly ChatMessage[]) =>
  messages.reduce((groups, m) => {
    const list = groups.get(m.conversationId) ?? [];
    list.push(m);
    return groups.set(m.conversationId, list);
  }, new Map<string, ChatMessage[]>());

const mergeById = (saved: readonly ChatMessage[], incoming: readonly ChatMessage[]) =>
  [...new Map([...saved, ...incoming].map((m) => [m.id, m])).values()].toSorted(
    (a, b) => a.timestamp - b.timestamp,
  );

/** Devolve quantas mensagens eram novas. */
export const saveSparkMessages = async (account: string, messages: readonly ChatMessage[]) => {
  let added = 0;
  for (const [conversationId, incoming] of groupByConversation(messages)) {
    const saved = await listSparkMessages(account, conversationId);
    const merged = mergeById(saved, incoming);
    added += merged.length - saved.length;
    await set(keyOf(account, conversationId), merged, store);
  }
  return added;
};
