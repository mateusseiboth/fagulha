/**
 * Conversa que o clique na notificação abre. Vai como texto até o Rust e volta igual: o Rust não
 * interpreta, só devolve no evento de clique.
 */
import type { ConversationKind } from "@core/encryption/encryptionPolicy";

export const NOTIFICATION_PROVIDERS = ["xmpp", "whatsapp", "telegram"] as const;
export type NotificationProvider = (typeof NOTIFICATION_PROVIDERS)[number];

export interface NotificationTarget {
  provider: NotificationProvider;
  id: string;
  /** Só no chat da empresa: conversa direta ou sala. */
  kind?: ConversationKind;
}

export const buildNotificationTarget = (target: NotificationTarget) => JSON.stringify(target);

const isProvider = (value: unknown): value is NotificationProvider =>
  NOTIFICATION_PROVIDERS.includes(value as NotificationProvider);

const readJson = (text: string): Record<string, unknown> | undefined => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

export const parseNotificationTarget = (text: string): NotificationTarget | undefined => {
  const value = readJson(text);
  if (!value || !isProvider(value.provider) || typeof value.id !== "string" || !value.id)
    return undefined;
  const kind = value.kind === "direct" || value.kind === "group" ? value.kind : undefined;
  return { provider: value.provider, id: value.id, ...(kind ? { kind } : {}) };
};
