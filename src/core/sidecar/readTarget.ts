/**
 * Que mensagem a conversa aberta marca como lida. A última do outro lado leva a confirmação de
 * leitura. Com uma resposta minha no fim e não lidas pendentes, vale a última do outro lado ou, sem
 * nenhuma, a minha: o sidecar não confirma mensagem minha, só zera o contador.
 */
interface ReadCandidate {
  id: string;
  fromMe: boolean;
}

export const pickReadTarget = (messages: readonly ReadCandidate[], unread: number) => {
  const last = messages.at(-1);
  if (!last) return undefined;
  if (!last.fromMe) return last.id;
  if (unread === 0) return undefined;
  return messages.findLast((m) => !m.fromMe)?.id ?? last.id;
};
