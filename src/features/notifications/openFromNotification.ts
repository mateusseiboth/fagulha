/**
 * Clique na notificação: troca para a aba do serviço e abre a conversa da mensagem.
 * A janela já veio para frente pelo Rust.
 */
import {
  parseNotificationTarget,
  type NotificationProvider,
  type NotificationTarget,
} from "@core/chat/notificationTarget";
import { platform } from "@lib/platform";
import { useChatStore } from "@stores/useChatStore";
import { useProviderStore } from "@stores/useProviderStore";
import { useUiStore } from "@stores/useUiStore";

const OPENERS: Record<NotificationProvider, (target: NotificationTarget) => void> = {
  xmpp: ({ id, kind }) => useChatStore.getState().openConversation(id, kind ?? "direct"),
  whatsapp: ({ id }) => useProviderStore.getState().openChat("whatsapp", id),
  telegram: ({ id }) => useProviderStore.getState().openChat("telegram", id),
};

const openFromNotification = (text: string) => {
  const target = parseNotificationTarget(text);
  if (!target) return;
  useUiStore.getState().setProvider(target.provider);
  OPENERS[target.provider](target);
};

platform.onNotificationClick(openFromNotification);
