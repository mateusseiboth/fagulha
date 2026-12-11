import { ChevronDown } from "lucide-react";
import { useMemo } from "react";
import { groupContacts, rankContacts, summarizePresence } from "@core/chat/contacts";
import { PRESENCE_LABEL } from "@core/chat/preview";
import type { RosterContact } from "@core/xmpp/stanzas/roster";
import { Avatar } from "@components/ui/Avatar";
import { cn } from "@lib/cn";
import { useContactClients } from "@features/sidebar/useContactClients";
import { useChatStore } from "@stores/useChatStore";
import { useSettingsStore } from "@stores/useSettingsStore";
import { useUiStore } from "@stores/useUiStore";
import { matchesSearch } from "@features/sidebar/useConversationTitle";

const ContactItem = ({ contact }: { contact: RosterContact }) => {
  const show = useChatStore((s) => summarizePresence(s.presences, contact.jid));
  const clients = useContactClients(contact.jid);
  const status = useChatStore(
    (s) => Object.values(s.presences[contact.jid] ?? {}).find((p) => p.status)?.status,
  );
  const open = useChatStore((s) => s.openConversation);
  const setTab = useUiStore((s) => s.setSidebarTab);

  return (
    <button
      onClick={() => {
        open(contact.jid, "direct");
        setTab("conversations");
      }}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-ink-800",
        show === "offline" && "opacity-55",
      )}
    >
      <Avatar jid={contact.jid} name={contact.name} size="sm" show={show} clients={clients} />
      <div className="min-w-0">
        <p className="truncate text-sm">{contact.name}</p>
        <p className="truncate text-xs text-ink-500">{status ?? PRESENCE_LABEL[show]}</p>
      </div>
    </button>
  );
};

export const ContactList = () => {
  const roster = useChatStore((s) => s.roster);
  const presences = useChatStore((s) => s.presences);
  const search = useUiStore((s) => s.search);
  const collapsedGroups = useSettingsStore((s) => s.collapsedGroups);
  const toggleGroup = useSettingsStore((s) => s.toggleGroup);

  const groups = useMemo(() => {
    const ranked = rankContacts(
      roster.filter((c) => matchesSearch(search, c.name, c.jid)),
      presences,
    );
    return groupContacts(ranked);
  }, [roster, presences, search]);

  return (
    <div className="flex flex-col gap-1">
      {groups.map(([group, contacts]) => {
        const online = contacts.filter(
          (c) => summarizePresence(presences, c.jid) !== "offline",
        ).length;
        // Buscando, o grupo fechado abre: senão o contato encontrado ficaria escondido.
        const collapsed = !search.trim() && !!collapsedGroups[group];
        return (
          <section key={group}>
            <button
              onClick={() => toggleGroup(group)}
              className="flex w-full items-center gap-1.5 px-3 pt-3 pb-1 text-[11px] font-semibold tracking-wider text-ink-500 uppercase hover:text-ink-300"
            >
              <ChevronDown
                className={cn("size-3.5 transition-transform", collapsed && "-rotate-90")}
              />
              <span className="flex-1 truncate text-left">{group}</span>
              <span className="font-normal tracking-normal normal-case">
                {online}/{contacts.length}
              </span>
            </button>
            {collapsed ? null : contacts.map((c) => <ContactItem key={c.jid} contact={c} />)}
          </section>
        );
      })}
    </div>
  );
};
