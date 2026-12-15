import { Hash, Loader2 } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";
import { isRetracted } from "@core/chat/messageReactions";
import {
  indexedTextOf,
  snippetOf,
  type IndexedMessage,
  type SearchPlan,
} from "@core/search/messageIndex";
import { Avatar } from "@components/ui/Avatar";
import { Dialog } from "@components/ui/Dialog";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useSearchIndexStore } from "@stores/useSearchIndexStore";
import { useUiStore } from "@stores/useUiStore";
import { openMessage } from "@features/chat/openMessage";
import { useGlobalSearch } from "@features/search/useGlobalSearch";
import { displayNameOf } from "@features/xmpp/storeSink";

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const countFormat = new Intl.NumberFormat("pt-BR");

const authorOf = ({ message }: IndexedMessage) => {
  if (message.direction === "out") return "Você";
  return message.type === "groupchat" ? (message.senderName ?? "") : displayNameOf(message.from);
};

const ConversationIcon = ({ entry }: { entry: IndexedMessage }) =>
  entry.message.type === "groupchat" ? (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-ink-800 text-ember-400">
      <Hash className="size-4" />
    </span>
  ) : (
    <Avatar jid={entry.conversationId} name={displayNameOf(entry.conversationId)} size="sm" />
  );

const Result = ({
  entry,
  plan,
  selected,
  onPick,
  onHover,
}: {
  entry: IndexedMessage;
  plan: SearchPlan;
  selected: boolean;
  onPick: () => void;
  onHover: () => void;
}) => {
  const snippet = snippetOf(indexedTextOf(entry), plan.needle);
  return (
    <button
      onClick={onPick}
      onMouseEnter={onHover}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left",
        selected && "bg-brand-500/15",
      )}
    >
      <ConversationIcon entry={entry} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2 text-xs text-ink-500">
          <span className="truncate font-medium text-ink-300">
            {displayNameOf(entry.conversationId)} · {authorOf(entry)}
          </span>
          <span className="shrink-0 tabular-nums">{dateFormat.format(entry.timestamp)}</span>
        </span>
        <span className="mt-0.5 line-clamp-2 block text-sm text-ink-200">
          {snippet.before}
          <mark className="rounded bg-brand-500/30 px-0.5 text-inherit">{snippet.match}</mark>
          {snippet.after}
        </span>
      </span>
    </button>
  );
};

const IndexStatus = () => {
  const crawling = useSearchIndexStore((s) => s.crawling);
  const total = useSearchIndexStore((s) => s.total);
  const count =
    total === undefined ? "" : `${countFormat.format(total)} mensagens neste computador.`;
  return (
    <p className="mt-3 text-[11px] text-ink-600">
      {crawling ? `Lendo o histórico das conversas. ${count}` : count} Setas escolhem · Enter abre
    </p>
  );
};

const Results = () => {
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState(0);
  const search = useGlobalSearch(term);
  const retractions = useChatStore((s) => s.retractions);
  const results = useMemo(
    () => (search.data ?? []).filter((entry) => !isRetracted(retractions, entry.message)),
    [search.data, retractions],
  );
  const current = Math.min(selected, Math.max(results.length - 1, 0));

  const pick = (entry: IndexedMessage | undefined) => {
    if (!entry) return;
    useUiStore.getState().setGlobalSearchOpen(false);
    openMessage(entry.message);
  };

  const KEYS: Record<string, () => void> = {
    ArrowDown: () => setSelected(Math.min(current + 1, results.length - 1)),
    ArrowUp: () => setSelected(Math.max(current - 1, 0)),
    Enter: () => pick(results[current]),
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const action = KEYS[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  const { plan } = search;
  const empty = plan && !search.isFetching && results.length === 0;

  return (
    <div>
      <div className="relative">
        <input
          autoFocus
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setSelected(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Buscar em todas as conversas"
          className="selectable h-11 w-full rounded-xl border border-ink-700 bg-ink-900 px-4 pr-10 text-sm outline-none focus:border-brand-500"
        />
        {search.isFetching ? (
          <Loader2 className="absolute top-3.5 right-3.5 size-4 animate-spin text-ink-500" />
        ) : null}
      </div>
      <div className="mt-3 flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto">
        {empty ? (
          <p className="px-3 py-6 text-center text-sm text-ink-500">Nenhuma mensagem encontrada.</p>
        ) : null}
        {plan
          ? results.map((entry, index) => (
              <Result
                key={entry.key}
                entry={entry}
                plan={plan}
                selected={index === current}
                onPick={() => pick(entry)}
                onHover={() => setSelected(index)}
              />
            ))
          : null}
      </div>
      <IndexStatus />
    </div>
  );
};

/** Ctrl+Shift+F: busca no texto já decifrado de todas as conversas da empresa. */
export const GlobalSearch = () => {
  const open = useUiStore((s) => s.globalSearchOpen);
  const setOpen = useUiStore((s) => s.setGlobalSearchOpen);
  return (
    <Dialog open={open} onClose={() => setOpen(false)} title="Buscar em todas as conversas">
      {open ? <Results /> : null}
    </Dialog>
  );
};
