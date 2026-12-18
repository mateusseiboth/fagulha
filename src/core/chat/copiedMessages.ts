/** Texto copiado de várias mensagens, no formato do WhatsApp Web: `[14:32, 18/12/2026] Fulano: texto`. */
export interface CopiedMessage {
  timestamp: number;
  sender: string;
  text: string;
}

const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export const formatCopiedMessage = (message: CopiedMessage) =>
  `[${timeFormat.format(message.timestamp)}, ${dateFormat.format(message.timestamp)}] ${message.sender}: ${message.text}`;

export const formatCopiedMessages = (messages: readonly CopiedMessage[]) =>
  messages.map(formatCopiedMessage).join("\n");
