/**
 * Linha do tempo da conversa: separador por dia e agrupamento de mensagens seguidas do mesmo
 * remetente (a bolha agrupada esconde nome e avatar repetidos).
 */
import { hasTwinIn } from "@core/chat/messageTwins";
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

/** Arquivo de sessão anterior: volta de uma vez da lista deste computador, com a data original. */
const isLocalRecord = (m: ChatMessage) => m.content.kind === "file";

/**
 * A mensagem mais antiga lida da conversa (banco deste computador ou servidor, inclusive o Spark
 * importado). É dela para trás que se lê a próxima página do banco.
 */
export const anchorOf = (messages: readonly ChatMessage[]) =>
  messages.find((m) => !isLocalRecord(m));

/**
 * A mais antiga que o SERVIDOR pode ter: o Spark importado é de antes do servidor ou o servidor não
 * tem. É dela para trás que se pede a próxima página ao MAM.
 */
export const serverAnchorOf = (messages: readonly ChatMessage[]) =>
  messages.find((m) => !isLocalRecord(m) && !m.importedFrom);

/**
 * Registro local não está no MAM: volta da lista deste computador com a data original. Mais antigo
 * que o histórico já carregado, ficaria no topo com um buraco até ele, e "Carregar mais antigas"
 * encheria o meio da lista sem mudar o topo. Fica escondido até o histórico alcançar a data dele.
 */
export const withoutDetachedRecords = (messages: readonly ChatMessage[], complete: boolean) => {
  const anchor = anchorOf(messages);
  if (complete || !anchor) return messages;
  return messages.filter((m) => !isLocalRecord(m) || m.timestamp >= anchor.timestamp);
};

/**
 * Dois arquivos importados da mesma conversa (o meu Spark e o do contato) trazem a mesma mensagem
 * com horas um pouco diferentes: fica a primeira. A que o servidor já tinha nem chega a ser
 * guardada (`withoutServerTwins` na importação).
 */
export const withoutImportedTwins = (messages: readonly ChatMessage[]) =>
  messages.filter(
    (m, i) =>
      !m.importedFrom || !hasTwinIn(messages, m, (other, j) => !other.importedFrom || j < i),
  );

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
