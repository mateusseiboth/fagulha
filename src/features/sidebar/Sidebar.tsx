import { Search, TextSearch } from "lucide-react";
import { IconButton } from "@components/ui/Button";
import { cn } from "@lib/cn";
import { useAccountStore } from "@stores/useAccountStore";
import { useUiStore, type SidebarTab } from "@stores/useUiStore";
import { ContactList } from "@features/sidebar/ContactList";
import { ConversationList } from "@features/sidebar/ConversationList";
import { RoomList } from "@features/sidebar/RoomList";
import { SavedList } from "@features/saved/SavedList";

const TABS: Array<{ id: SidebarTab; label: string }> = [
  { id: "conversations", label: "Conversas" },
  { id: "contacts", label: "Contatos" },
  { id: "rooms", label: "Salas" },
  { id: "saved", label: "Salvas" },
];

const TAB_CONTENT: Record<SidebarTab, () => React.ReactNode> = {
  conversations: () => <ConversationList />,
  contacts: () => <ContactList />,
  rooms: () => <RoomList />,
  saved: () => <SavedList />,
};

const STATUS_TEXT: Record<string, string> = {
  connecting: "Conectando",
  reconnecting: "Reconectando",
  offline: "Desconectado",
  error: "Sem conexão",
};

export const Sidebar = () => {
  const tab = useUiStore((s) => s.sidebarTab);
  const setTab = useUiStore((s) => s.setSidebarTab);
  const search = useUiStore((s) => s.search);
  const setSearch = useUiStore((s) => s.setSearch);
  const status = useAccountStore((s) => s.status);

  return (
    <aside className="flex w-[320px] shrink-0 flex-col border-r border-ink-800 bg-ink-900">
      <div className="px-4 pt-5 pb-3">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-lg font-semibold tracking-tight">Mensagens</h1>
          {STATUS_TEXT[status] ? (
            <span className="flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300">
              <span className="size-1.5 animate-pulse rounded-full bg-amber-400" />
              {STATUS_TEXT[status]}
            </span>
          ) : null}
        </div>
        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar"
              className="h-9 w-full rounded-xl bg-ink-800 pr-3 pl-9 text-sm text-ink-100 placeholder:text-ink-500 outline-none focus:ring-2 focus:ring-brand-500/30 selectable"
            />
          </div>
          <IconButton
            onClick={() => useUiStore.getState().setGlobalSearchOpen(true)}
            title="Buscar nas mensagens de todas as conversas (Ctrl+Shift+F)"
            className="size-9 shrink-0 rounded-xl bg-ink-800"
          >
            <TextSearch className="size-4" />
          </IconButton>
        </div>
        <div className="mt-3 flex gap-1 rounded-xl bg-ink-850 p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "flex-1 rounded-lg py-1.5 text-xs font-medium text-ink-400 transition-colors hover:text-ink-200",
                tab === t.id && "bg-ink-750 text-ink-100 shadow",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">{TAB_CONTENT[tab]()}</div>
    </aside>
  );
};
