/**
 * Abre a conversa da mensagem e pede à lista para ir até ela (`focusMessage`). Mensagem antiga: a
 * lista puxa o histórico até ela aparecer; o destaque sai alguns segundos depois de aparecer.
 * `jumpToMessage` faz o mesmo dentro da conversa aberta (clique na citação da resposta), pelo id
 * da stanza ou pelo do servidor.
 */
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";

const HIGHLIGHT_MS = 4000;
/** Histórico que não chega até ela (apagada no servidor, por exemplo): desiste. */
const GIVE_UP_MS = 90_000;

const isLoaded = (conversationId: string, id: string) =>
  (useChatStore.getState().messages[conversationId] ?? []).some(
    (m) => m.id === id || m.serverId === id,
  );

const clearFocusLater = (id: string, delay: number) =>
  window.setTimeout(() => {
    if (useUiStore.getState().focusMessageId === id) useUiStore.getState().focusMessage(undefined);
  }, delay);

const clearWhenLoaded = (conversationId: string, id: string) => {
  if (isLoaded(conversationId, id)) return void clearFocusLater(id, HIGHLIGHT_MS);
  const giveUp = clearFocusLater(id, GIVE_UP_MS);
  const stop = useChatStore.subscribe(() => {
    if (!isLoaded(conversationId, id)) return;
    stop();
    window.clearTimeout(giveUp);
    clearFocusLater(id, HIGHLIGHT_MS);
  });
};

export const jumpToMessage = (conversationId: string, id: string) => {
  useUiStore.getState().focusMessage(id);
  clearWhenLoaded(conversationId, id);
};

export const openMessage = (message: ChatMessage) => {
  const ui = useUiStore.getState();
  ui.setProvider("xmpp");
  useChatStore
    .getState()
    .openConversation(message.conversationId, message.type === "groupchat" ? "group" : "direct");
  ui.setSidebarTab("conversations");
  jumpToMessage(message.conversationId, message.id);
};
