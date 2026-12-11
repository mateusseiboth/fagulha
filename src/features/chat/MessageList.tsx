import { useVirtualizer } from "@tanstack/react-virtual";
import { Loader2 } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { buildTimeline, type TimelineItem } from "@core/chat/timeline";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";
import { MessageBubble } from "@features/chat/MessageBubble";
import { useHistory } from "@features/chat/useHistory";
import { TypingIndicator } from "@features/chat/TypingIndicator";

const EMPTY: never[] = [];
const NEAR_BOTTOM_PX = 120;
const LOAD_MORE_PX = 300;

const TIMELINE_VIEWS: {
  [K in TimelineItem["kind"]]: (item: Extract<TimelineItem, { kind: K }>) => React.ReactNode;
} = {
  day: (item) => (
    <div className="flex justify-center py-3">
      <span className="rounded-full bg-ink-800/80 px-3 py-1 text-[11px] font-medium text-ink-400 backdrop-blur">
        {item.label}
      </span>
    </div>
  ),
  message: (item) => <MessageBubble message={item.message} first={item.first} last={item.last} />,
};

const renderItem = (item: TimelineItem) =>
  (TIMELINE_VIEWS[item.kind] as (i: TimelineItem) => React.ReactNode)(item);

/** Topo da conversa: carregando, botão para buscar mais antigas, ou o começo do histórico. */
/** Altura fixa: a linha aparecer e sumir não empurra a lista (a tela "piscava"). */
const HistoryTopFrame = ({ children }: { children: React.ReactNode }) => (
  <div className="flex h-11 items-center justify-center">{children}</div>
);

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
  const items = useMemo(() => buildTimeline(messages), [messages]);
  const history = useHistory(conversationId, kind);
  const typing = useChatStore((s) => s.chatStates[conversationId] === "composing");
  const focusId = useUiStore((s) => s.focusMessageId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const previousTotal = useRef(0);
  const previousFirstKey = useRef<string | undefined>(undefined);

  // O projeto não usa o React Compiler; a regra existe para ele. O virtualizer é a peça que
  // mantém a lista leve, e a medição dinâmica dele depende de funções não memoizáveis.
  // oxlint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 64,
    getItemKey: (i) => items[i]?.key ?? i,
    overscan: 12,
  });

  // Página antiga entrou no topo: compensa a rolagem para a tela não pular.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const total = virtualizer.getTotalSize();
    const firstKey = items[0]?.key;
    if (
      el &&
      previousFirstKey.current &&
      firstKey !== previousFirstKey.current &&
      !stickToBottom.current
    ) {
      el.scrollTop += total - previousTotal.current;
    }
    previousTotal.current = total;
    previousFirstKey.current = firstKey;
  });

  useEffect(() => {
    if (!stickToBottom.current || items.length === 0) return;
    virtualizer.scrollToIndex(items.length - 1, { align: "end" });
  }, [items.length, virtualizer]);

  useEffect(() => {
    stickToBottom.current = true;
  }, [conversationId]);

  // A busca escolheu uma mensagem: rola até ela, no meio da tela.
  useEffect(() => {
    if (!focusId) return;
    const index = items.findIndex((i) => i.key === focusId);
    if (index < 0) return;
    stickToBottom.current = false;
    virtualizer.scrollToIndex(index, { align: "center" });
  }, [focusId, items, virtualizer]);

  // O balão de "digitando" aparece no fim: quem já estava embaixo continua vendo.
  useEffect(() => {
    const el = scrollRef.current;
    if (!typing || !el || !stickToBottom.current) return;
    el.scrollTop = el.scrollHeight;
  }, [typing]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (el.scrollTop < LOAD_MORE_PX && history.hasNextPage && !history.isFetchingNextPage)
      void history.fetchNextPage();
  };

  return (
    <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto py-4">
      <HistoryTop
        loading={history.isFetching}
        hasMore={!!history.hasNextPage}
        onLoad={() => void history.fetchNextPage()}
      />
      <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((row) => {
          const item = items[row.index];
          if (!item) return null;
          return (
            <div
              key={row.key}
              data-index={row.index}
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
  );
};
