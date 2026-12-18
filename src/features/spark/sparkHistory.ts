/**
 * Banco ANTIGO do histórico importado do Spark (uma lista por conta e conversa). Hoje a importação
 * grava no banco de mensagens (`@features/history/localHistory`); isto só serve para copiar de lá,
 * uma vez, o que foi importado antes. Ler a lista inteira ao abrir a conversa é que travava a tela
 * com anos de histórico.
 */
import { createStore, get, keys } from "idb-keyval";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

const store = createStore("fagulha-spark", "conversations");

/** Cada conversa importada da conta, uma por vez (a lista de uma conversa já pode ser grande). */
export const forEachSparkConversation = async (
  account: string,
  visit: (messages: ChatMessage[]) => Promise<void>,
) => {
  const prefix = `${account}|`;
  const mine = (await keys<string>(store)).filter((key) => key.startsWith(prefix));
  for (const key of mine) await visit((await get<ChatMessage[]>(key, store)) ?? []);
};
