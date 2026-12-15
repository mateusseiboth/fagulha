/**
 * Abre a conversa da mensagem e pede à lista para ir até ela (`focusMessage`). Mensagem antiga: a
 * lista puxa o histórico até ela aparecer; o destaque sai alguns segundos depois de aparecer.
 */
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";

const HIGHLIGHT_MS = 4000;
/** Histórico que não chega até ela (apagada no servidor, por exemplo): desiste. */
const GIVE_UP_MS = 90_000;

const isLoaded = ({ conversationId, id }: ChatMessage) =>
  (useChatStore.getState().messages[conversationId] ?? []).some((m) => m.id === id);

const clearFocusLater = (id: string, delay: number) =>
  window.setTimeout(() => {
    if (useUiStore.getState().focusMessageId === id) useUiStore.getState().focusMessage(undefined);
  }, delay);

const clearWhenLoaded = (message: ChatMessage) => {
  if (isLoaded(message)) return void clearFocusLater(message.id, HIGHLIGHT_MS);
  const giveUp = clearFocusLater(message.id, GIVE_UP_MS);
  const stop = useChatStore.subscribe(() => {
    if (!isLoaded(message)) return;
    stop();
    window.clearTimeout(giveUp);
    clearFocusLater(message.id, HIGHLIGHT_MS);
  });
};

export const openMessage = (message: ChatMessage) => {
  const ui = useUiStore.getState();
  ui.setProvider("xmpp");
  useChatStore
    .getState()
    .openConversation(message.conversationId, message.type === "groupchat" ? "group" : "direct");
  ui.setSidebarTab("conversations");
  ui.focusMessage(message.id);
  clearWhenLoaded(message);
};
