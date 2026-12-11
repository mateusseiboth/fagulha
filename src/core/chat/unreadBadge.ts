/** Contas de não lidas: por serviço (barra lateral) e o número do ícone na barra de tarefas. */
import type { Conversation } from "@core/chat/conversationReducer";
import type { NotificationProvider } from "@core/chat/notificationTarget";

export type UnreadCounts = Record<NotificationProvider, number>;

const MAX_BADGE = 99;

export const countUnread = (conversations: Record<string, Conversation>) =>
  Object.values(conversations).reduce((sum, c) => sum + c.unread, 0);

/** Com WhatsApp e Telegram escondidos (Ctrl+B) o número não os denuncia. */
export const taskbarUnread = (counts: UnreadCounts, externalVisible: boolean) =>
  counts.xmpp + (externalVisible ? counts.whatsapp + counts.telegram : 0);

export const badgeLabelOf = (count: number) => {
  if (count <= 0) return undefined;
  return count > MAX_BADGE ? `${MAX_BADGE}+` : String(count);
};
