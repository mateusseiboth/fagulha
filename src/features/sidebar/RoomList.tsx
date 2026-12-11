import { Hash } from "lucide-react";
import { localOf } from "@core/xmpp/jid";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";
import { matchesSearch } from "@features/sidebar/useConversationTitle";

export const RoomList = () => {
  const bookmarks = useChatStore((s) => s.bookmarks);
  const occupants = useChatStore((s) => s.occupants);
  const open = useChatStore((s) => s.openConversation);
  const setTab = useUiStore((s) => s.setSidebarTab);
  const search = useUiStore((s) => s.search);
  const rooms = bookmarks.filter((b) => matchesSearch(search, b.name, b.room));

  if (rooms.length === 0)
    return (
      <p className="px-6 pt-16 text-center text-sm text-ink-500">
        Nenhuma sala favorita nesta conta.
      </p>
    );

  return (
    <div className="flex flex-col gap-0.5">
      {rooms.map((b) => (
        <button
          key={b.room}
          onClick={() => {
            open(b.room, "group");
            setTab("conversations");
          }}
          className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-ink-800"
        >
          <span className="flex size-9 items-center justify-center rounded-xl bg-ink-800 text-ember-400">
            <Hash className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm">{b.name ?? localOf(b.room)}</p>
            <p className="truncate text-xs text-ink-500">
              {Object.keys(occupants[b.room] ?? {}).length} na sala
            </p>
          </div>
        </button>
      ))}
    </div>
  );
};
