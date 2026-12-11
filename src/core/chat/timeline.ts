/**
 * Linha do tempo da conversa: separador por dia e agrupamento de mensagens seguidas do mesmo
 * remetente (a bolha agrupada esconde nome e avatar repetidos).
 */
import { bareJid } from "@core/xmpp/jid";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

export type TimelineItem =
  | { kind: "day"; key: string; label: string }
  | { kind: "message"; key: string; message: ChatMessage; first: boolean; last: boolean };

const GROUP_GAP_MS = 5 * 60_000;

/** Na sala o remetente é o apelido (recurso); na conversa direta, a conta. */
const senderKey = (m: ChatMessage) =>
  m.type === "groupchat" ? m.from : `${m.direction}:${bareJid(m.from)}`;

const isSameGroup = (
  a: ChatMessage | undefined,
  b: ChatMessage | undefined,
  dayOf: (ts: number) => string,
) =>
  !!a &&
  !!b &&
  senderKey(a) === senderKey(b) &&
  b.timestamp - a.timestamp <= GROUP_GAP_MS &&
  dayOf(a.timestamp) === dayOf(b.timestamp);

export const buildTimeline = (
  messages: readonly ChatMessage[],
  { timeZone }: { timeZone?: string } = {},
): TimelineItem[] => {
  const format = new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const dayOf = (ts: number) => format.format(ts);

  return messages.flatMap((message, i) => {
    const previous = messages[i - 1];
    const next = messages[i + 1];
    const day = dayOf(message.timestamp);
    const separator: TimelineItem[] =
      previous && dayOf(previous.timestamp) === day
        ? []
        : [{ kind: "day", key: `day-${day}`, label: day }];
    return [
      ...separator,
      {
        kind: "message",
        key: message.id,
        message,
        first: !isSameGroup(previous, message, dayOf),
        last: !isSameGroup(message, next, dayOf),
      },
    ];
  });
};
