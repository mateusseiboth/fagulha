/**
 * Estado do botão de descer: aparece quando a lista sai do fim e conta as mensagens recebidas
 * depois disso. Ao sair do fim, tudo o que já está carregado conta como visto.
 */
import { useMemo, useState } from "react";

/** `isIncoming` precisa ser estável (função do módulo): entra na memória da contagem. */
export const useJumpToBottom = <T extends { timestamp: number }>(
  messages: readonly T[],
  isIncoming: (message: T) => boolean,
) => {
  const [leftAt, setLeftAt] = useState<number>();
  const away = leftAt !== undefined;
  const newCount = useMemo(
    () => (away ? messages.filter((m) => isIncoming(m) && m.timestamp > leftAt).length : 0),
    [messages, isIncoming, away, leftAt],
  );

  /** Chamado no `onScroll` com "está no fim?". */
  const onPosition = (atEnd: boolean) => {
    if (atEnd === !away) return;
    setLeftAt(atEnd ? undefined : (messages.at(-1)?.timestamp ?? 0));
  };

  return { away, newCount, onPosition };
};
