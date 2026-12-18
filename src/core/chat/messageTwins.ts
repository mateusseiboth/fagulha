/**
 * A mesma mensagem vista por dois caminhos: o transcript do Spark (sem id, só texto e hora) e o
 * arquivo do servidor. Gêmeas = mesma direção, mesmo texto e até 2 min de diferença (o Spark grava a
 * hora da máquina, o servidor a dele).
 *
 * O Spark grava o corpo inteiro, com o fallback da resposta ("> citação\n") ou da encaminhada
 * ("Encaminhada de Fulano:\n"), e o Fagulha tira o fallback do texto: por isso vale também o texto
 * que termina no outro depois de uma quebra de linha.
 */
import type { ChatMessage } from "@core/xmpp/stanzas/message";

const TWIN_WINDOW_MS = 2 * 60_000;

const comparableText = (m: ChatMessage) =>
  m.content.kind === "text" ? m.content.text.trim() : `[${m.content.kind}]`;

const isSameText = (a: string, b: string) =>
  a === b || a.endsWith(`\n${b}`) || b.endsWith(`\n${a}`);

const isTwin = (a: ChatMessage, b: ChatMessage) =>
  a.direction === b.direction && isSameText(comparableText(a), comparableText(b));

/** Primeiro índice com horário >= `at` numa lista em ordem de horário. */
const firstAtOrAfter = (sorted: readonly ChatMessage[], at: number) => {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((sorted[middle]?.timestamp ?? 0) < at) low = middle + 1;
    else high = middle;
  }
  return low;
};

/** Há gêmea de `message` em `sorted` (em ordem de horário) que `accept` aceita? */
export const hasTwinIn = (
  sorted: readonly ChatMessage[],
  message: ChatMessage,
  accept: (other: ChatMessage, index: number) => boolean = () => true,
) => {
  const end = message.timestamp + TWIN_WINDOW_MS;
  for (let i = firstAtOrAfter(sorted, message.timestamp - TWIN_WINDOW_MS); i < sorted.length; i++) {
    const other = sorted[i];
    if (!other || other.timestamp > end) return false;
    if (other !== message && accept(other, i) && isTwin(other, message)) return true;
  }
  return false;
};

/** Importadas que o servidor ainda não tem: só estas precisam ficar guardadas aqui. */
export const withoutServerTwins = (
  imported: readonly ChatMessage[],
  server: readonly ChatMessage[],
) => {
  const sorted = server.toSorted((a, b) => a.timestamp - b.timestamp);
  return imported.filter((m) => !hasTwinIn(sorted, m));
};
