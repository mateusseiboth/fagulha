/** Notificação de mensagem (empresa, WhatsApp e Telegram). O texto depende do sistema. */
import { notificationTextOf, type MessageNotification } from "@core/chat/notificationText";
import { buildNotificationTarget, type NotificationTarget } from "@core/chat/notificationTarget";
import { platform } from "@lib/platform";

export const notifyMessage = (message: MessageNotification & { target: NotificationTarget }) => {
  const { title, body } = notificationTextOf(platform.os, message);
  return platform.notify(title, body, buildNotificationTarget(message.target));
};
