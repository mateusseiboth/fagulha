/**
 * Mensagem automática de férias, com a mesma regra do Dino custom: só conversa direta, só o que
 * chegou para mim, no máximo uma vez por hora por contato. Carbon fica de fora: o aparelho que
 * recebeu a mensagem de fato é quem responde (senão Dino e Fagulha responderiam em dobro).
 */
import type { ChatMessage } from "@core/xmpp/stanzas/message";

export const VACATION_COOLDOWN_MS = 60 * 60_000;

const REPLIABLE_KINDS = new Set(["text", "sticker", "event"]);

export const shouldReplyVacation = ({
  message,
  enabled,
  text,
  lastRepliedAt,
  now,
}: {
  message: ChatMessage;
  enabled: boolean;
  text: string;
  lastRepliedAt: number | undefined;
  now: number;
}) =>
  enabled &&
  text.trim().length > 0 &&
  message.type === "chat" &&
  message.direction === "in" &&
  !message.carbon &&
  REPLIABLE_KINDS.has(message.content.kind) &&
  (lastRepliedAt === undefined || now - lastRepliedAt >= VACATION_COOLDOWN_MS);
