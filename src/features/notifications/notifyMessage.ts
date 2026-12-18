/** Notificação de mensagem (empresa, WhatsApp e Telegram). O texto só se a pessoa ligou a opção. */
import { notificationTextOf, type MessageNotification } from "@core/chat/notificationText";
import { buildNotificationTarget, type NotificationTarget } from "@core/chat/notificationTarget";
import { platform } from "@lib/platform";
import { useSettingsStore } from "@stores/useSettingsStore";

export const notifyMessage = (message: MessageNotification & { target: NotificationTarget }) => {
  const { title, body } = notificationTextOf(useSettingsStore.getState().notificationText, message);
  return platform.notify(title, body, buildNotificationTarget(message.target));
};
