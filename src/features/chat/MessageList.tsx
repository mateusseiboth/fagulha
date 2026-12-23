import { useVirtualizer } from "@tanstack/react-virtual";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  buildTimeline,
  withoutDetachedRecords,
  withoutImportedTwins,
  type TimelineItem,
} from "@core/chat/timeline";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";
import { MessageBubble } from "@features/chat/MessageBubble";
import { useHistory } from "@features/chat/useHistory";
import { TypingIndicator } from "@features/chat/TypingIndicator";
import { toCopiedMessage } from "@features/chat/copiedMessage";
import { copyIdProps, useCopyWithSender } from "@hooks/useCopyWithSender";
import { useJumpToBottom } from "@hooks/useJumpToBottom";
import { JumpToBottomButton } from "@features/chat/JumpToBottomButton";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

const EMPTY: never[] = [];
const NEAR_BOTTOM_PX = 120;
const LOAD_MORE_PX = 300;
/** Espaço da linha do topo (`HistoryTop`, 44 px) mais a margem. Fica DENTRO da conta da lista. */
const TOP_SPACE_PX = 60;
const BOTTOM_SPACE_PX = 16;

const TIMELINE_VIEWS: {
  [K in TimelineItem["kind"]]: (item: Extract<TimelineItem, { kind: K }>) => React.ReactNode;
} = {
  day: (item) => (
    <div className="flex justify-center py-3">
      <span className="rounded-full bg-ink-800/80 px-3 py-1 text-[11px] font-medium text-ink-400">
        {item.label}
      </span>
    </div>
  ),
  message: (item) => <MessageBubble message={item.message} first={item.first} last={item.last} />,
};

/** Só a linha de mensagem entra na cópia com remetente (o separador de dia fica de fora). */
const copyPropsOf = (item: TimelineItem) => (item.kind === "message" ? copyIdProps(item.key) : {});

/** A citação da resposta na sala aponta para o id da sala (`serverId`), não o da stanza. */
const isFocusOf = (item: TimelineItem, id: string) =>
  item.key === id || (item.kind === "message" && item.message.serverId === id);

const isIncoming = (message: ChatMessage) => message.direction === "in";

const renderItem = (item: TimelineItem) =>
  (TIMELINE_VIEWS[item.kind] as (i: TimelineItem) => React.ReactNode)(item);

/** Altura fixa: a linha aparecer e sumir não empurra a lista (a tela "piscava"). */
const HistoryTopFrame = ({ children }: { children: React.ReactNode }) => (
  <div className="absolute inset-x-0 top-3 flex h-11 items-center justify-center">{children}</div>
);

/** Topo da conversa: carregando, botão para buscar mais antigas, ou o começo do histórico. */
const HistoryTop = ({
  loading,
  hasMore,
  onLoad,
}: {
  loading: boolean;
  hasMore: boolean;
  onLoad: () => void;
}) => {
  if (loading)
    return (
      <HistoryTopFrame>
        <span className="flex items-center gap-2 text-xs text-ink-500">
          <Loader2 className="size-4 animate-spin" />
          Buscando mensagens antigas
        </span>
      </HistoryTopFrame>
    );
  if (!hasMore)
    return (
      <HistoryTopFrame>
        <p className="text-xs text-ink-600">Começo da conversa</p>
      </HistoryTopFrame>
    );
  return (
    <HistoryTopFrame>
      <button
        onClick={onLoad}
        className="rounded-full bg-ink-800 px-4 py-1.5 text-xs text-ink-300 hover:bg-ink-750 hover:text-ink-100"
      >
        Carregar mais antigas
      </button>
    </HistoryTopFrame>
  );
};

/**
 * Lista virtualizada: só as mensagens visíveis existem no DOM. É o que mantém memória e CPU
 * baixas com histórico grande. Rolar até o topo busca a página anterior no servidor.
 */
export const MessageList = ({
  conversationId,
  kind,
}: {
  conversationId: string;
  kind: ConversationKind;
}) => {
  const messages = useChatStore((s) => s.messages[conversationId] ?? EMPTY);
  const complete = useChatStore((s) => s.historyComplete[conversationId] === true);
  const items = useMemo(
    () => buildTimeline(withoutDetachedRecords(withoutImportedTwins(messages), complete)),
    [messages, complete],
  );
  const history = useHistory(conversationId, kind);
  const typing = useChatStore((s) => s.chatStates[conversationId] === "composing");
  const focusId = useUiStore((s) => s.focusMessageId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const onCopy = useCopyWithSender(
    useCallback(
      (id: string) => {
        const message = messages.find((m) => m.id === id);
        return message ? toCopiedMessage(message) : undefined;
      },
      [messages],
    ),
  );
  // O projeto não usa o React Compiler; a regra existe para ele. O virtualizer é a peça que
  // mantém a lista leve, e a medição dinâmica dele depende de funções não memoizáveis.
  // oxlint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 64,
    getItemKey: (i) => items[i]?.key ?? i,
    overscan: 12,
    paddingStart: TOP_SPACE_PX,
    paddingEnd: BOTTOM_SPACE_PX,
    // Histórico que entra em cima não mexe no que está na tela (sem isto a lista desmontava e
    // montava todos os balões: a conversa piscava). Mensagem nova é seguida só por quem está no fim.
    anchorTo: "end",
    followOnAppend: true,
    scrollEndThreshold: NEAR_BOTTOM_PX,
  });

  // Abre já no fim, antes de a tela ser desenhada. O ChatPane remonta a lista a cada conversa.
  const isPositioned = useRef(false);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || isPositioned.current || items.length === 0) return;
    isPositioned.current = true;
    el.scrollTop = el.scrollHeight;
    virtualizer.scrollToEnd();
  }, [items.length, virtualizer]);
  // O StrictMode desmonta e monta os efeitos: posiciona de novo.
  useLayoutEffect(() => () => void (isPositioned.current = false), []);

  // Mensagem que não está carregada (busca em todas as conversas, salvas antigas): puxa o
  // histórico, página a página, até ela aparecer.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = history;
  useEffect(() => {
    if (!focusId || !hasNextPage || isFetchingNextPage) return;
    if (items.some((i) => isFocusOf(i, focusId))) return;
    void fetchNextPage();
  }, [focusId, items, hasNextPage, isFetchingNextPage, fetchNextPage]);

  // A busca escolheu uma mensagem: rola até ela, no meio da tela.
  const focusIndex = focusId ? items.findIndex((i) => isFocusOf(i, focusId)) : -1;
  useEffect(() => {
    if (focusIndex < 0) return;
    virtualizer.scrollToIndex(focusIndex, { align: "center" });
  }, [focusIndex, virtualizer]);

  // O balão de "digitando" aparece no fim: quem já estava embaixo continua vendo.
  useEffect(() => {
    const el = scrollRef.current;
    if (!typing || !el || !virtualizer.isAtEnd(NEAR_BOTTOM_PX)) return;
    el.scrollTop = el.scrollHeight;
  }, [typing, virtualizer]);

  const jump = useJumpToBottom(messages, isIncoming);
  const goToEnd = () => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    virtualizer.scrollToEnd();
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    jump.onPosition(virtualizer.isAtEnd(NEAR_BOTTOM_PX));
    if (el.scrollTop < LOAD_MORE_PX && history.hasNextPage && !history.isFetchingNextPage)
      void history.fetchNextPage();
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onCopy={onCopy}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
      >
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          <HistoryTop
            loading={history.isFetching}
            hasMore={!!history.hasNextPage}
            onLoad={() => void history.fetchNextPage()}
          />
          {virtualizer.getVirtualItems().map((row) => {
            const item = items[row.index];
            if (!item) return null;
            return (
              <div
                key={row.key}
                data-index={row.index}
                {...copyPropsOf(item)}
                ref={virtualizer.measureElement}
                className="absolute top-0 left-0 w-full"
                style={{ transform: `translateY(${row.start}px)` }}
              >
                {renderItem(item)}
              </div>
            );
          })}
        </div>
        <TypingIndicator conversationId={conversationId} />
      </div>
      {jump.away ? <JumpToBottomButton count={jump.newCount} onClick={goToEnd} /> : null}
    </div>
  );
};
