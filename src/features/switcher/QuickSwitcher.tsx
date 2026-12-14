import { Hash } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  buildSwitcherEntries,
  findSwitcherEntries,
  type SwitcherEntry,
} from "@core/chat/quickSwitcher";
import { Avatar } from "@components/ui/Avatar";
import { Dialog } from "@components/ui/Dialog";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";

const useEntries = () => {
  const { roster, bookmarks, conversations } = useChatStore(
    useShallow((s) => ({
      roster: s.roster,
      bookmarks: s.bookmarks,
      conversations: s.conversations,
    })),
  );
  return useMemo(
    () => buildSwitcherEntries({ roster, bookmarks, conversations }),
    [roster, bookmarks, conversations],
  );
};

/** Vai para a conversa de qualquer tela, inclusive do WhatsApp e do Telegram. */
const goTo = (entry: SwitcherEntry) => {
  useUiStore.getState().setProvider("xmpp");
  useUiStore.getState().setSidebarTab("conversations");
  useChatStore.getState().openConversation(entry.id, entry.kind);
  useUiStore.getState().setSwitcherOpen(false);
};

const Results = () => {
  const entries = useEntries();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const results = useMemo(() => findSwitcherEntries(entries, query), [entries, query]);

  const KEYS: Record<string, () => void> = {
    ArrowDown: () => setSelected((i) => Math.min(i + 1, results.length - 1)),
    ArrowUp: () => setSelected((i) => Math.max(i - 1, 0)),
    Enter: () => {
      const entry = results[selected];
      if (entry) goTo(entry);
    },
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const action = KEYS[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  return (
    <div>
      <input
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setSelected(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Nome do contato ou da sala"
        className="selectable h-11 w-full rounded-xl border border-ink-700 bg-ink-900 px-4 text-sm outline-none focus:border-brand-500"
      />
      <div className="mt-3 flex max-h-80 flex-col gap-0.5 overflow-y-auto">
        {results.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-ink-500">Ninguém encontrado.</p>
        ) : null}
        {results.map((entry, index) => (
          <button
            key={entry.id}
            onClick={() => goTo(entry)}
            onMouseEnter={() => setSelected(index)}
            className={cn(
              "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left",
              index === selected && "bg-brand-500/15",
            )}
          >
            {entry.kind === "group" ? (
              <span className="flex size-8 items-center justify-center rounded-xl bg-ink-800 text-ember-400">
                <Hash className="size-4" />
              </span>
            ) : (
              <Avatar jid={entry.id} name={entry.name} size="sm" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{entry.name}</span>
              <span className="block truncate text-xs text-ink-500">{entry.id}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-ink-600">Setas escolhem · Enter abre · Esc fecha</p>
    </div>
  );
};

/** Ctrl+J: digitar parte do nome e ir direto para a conversa. */
export const QuickSwitcher = () => {
  const open = useUiStore((s) => s.switcherOpen);
  const setOpen = useUiStore((s) => s.setSwitcherOpen);
  const close = () => setOpen(false);
  return (
    <Dialog open={open} onClose={close} title="Ir para a conversa">
      {open ? <Results /> : null}
    </Dialog>
  );
};
