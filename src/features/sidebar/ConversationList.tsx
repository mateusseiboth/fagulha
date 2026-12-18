import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ListChecks,
  Lock,
  MessageSquarePlus,
  Pin,
  PinOff,
} from "lucide-react";
import { useCallback, useState, type MouseEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { summarizePresence } from "@core/chat/contacts";
import { sortConversations, type Conversation } from "@core/chat/conversationReducer";
import { isRetracted } from "@core/chat/messageReactions";
import { formatListTime, previewOf } from "@core/chat/preview";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { ContextMenu } from "@components/ui/ContextMenu";
import { Avatar } from "@components/ui/Avatar";
import { cn } from "@lib/cn";
import { useContactClients } from "@features/sidebar/useContactClients";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";
import { matchesSearch, useConversationTitle } from "@features/sidebar/useConversationTitle";
import {
  ConversationSelectionBar,
  SelectionMark,
} from "@features/sidebar/ConversationSelectionBar";
import { useListSelection, type ListSelection } from "@hooks/useListSelection";

const usePreview = (last: ChatMessage | undefined) => {
  const retracted = useChatStore((s) => !!last && isRetracted(s.retractions, last));
  if (!last) return "Sem mensagens ainda";
  const prefix = last.direction === "out" ? "Você: " : "";
  return `${prefix}${retracted ? "Mensagem apagada" : previewOf(last.content)}`;
};

/** Botão direito na conversa: fixar no topo, arquivar e selecionar várias. */
const useConversationMenu = (id: string, onSelectMany: () => void) => {
  const pinned = useChatStore((s) => !!s.pinned[id]);
  const archived = useChatStore((s) => s.archived[id] !== undefined);
  const togglePin = useChatStore((s) => s.togglePin);
  const archive = useChatStore((s) => s.archive);
  const unarchive = useChatStore((s) => s.unarchive);
  const [position, setPosition] = useState<{ x: number; y: number }>();
  const close = useCallback(() => setPosition(undefined), []);
  const open = (event: MouseEvent) => {
    event.preventDefault();
    setPosition({ x: event.clientX, y: event.clientY });
  };
  const menu = position ? (
    <ContextMenu
      position={position}
      onClose={close}
      items={[
        {
          label: pinned ? "Desafixar" : "Fixar no topo",
          icon: pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />,
          onSelect: () => togglePin(id),
          disabled: archived,
        },
        {
          label: archived ? "Desarquivar" : "Arquivar",
          icon: archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />,
          onSelect: () => (archived ? unarchive([id]) : archive([id])),
        },
        {
          label: "Selecionar conversas",
          icon: <ListChecks className="size-4" />,
          onSelect: onSelectMany,
        },
      ]}
    />
  ) : null;
  return { pinned, open, menu };
};

const ConversationItem = ({
  conversation,
  selection,
}: {
  conversation: Conversation;
  selection: ListSelection;
}) => {
  const title = useConversationTitle(conversation.id);
  const active = useChatStore((s) => s.activeId === conversation.id);
  const clients = useContactClients(conversation.id);
  const show = useChatStore((s) =>
    conversation.kind === "direct" ? summarizePresence(s.presences, conversation.id) : undefined,
  );
  const typing = useChatStore((s) => s.chatStates[conversation.id] === "composing");
  const open = useChatStore((s) => s.openConversation);
  const last = conversation.lastMessage;
  const preview = usePreview(last);
  const menu = useConversationMenu(conversation.id, () => selection.start(conversation.id));
  const checked = selection.selected.has(conversation.id);
  const onClick = () =>
    selection.selecting
      ? selection.toggle(conversation.id)
      : open(conversation.id, conversation.kind);

  return (
    <>
      <button
        onClick={onClick}
        onContextMenu={menu.open}
        className={cn(
          "flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-ink-800",
          active && "bg-gradient-to-r from-brand-500/15 to-transparent hover:from-brand-500/20",
          checked && "bg-brand-500/10",
        )}
      >
        {selection.selecting ? <SelectionMark checked={checked} /> : null}
        <Avatar
          jid={conversation.id}
          clients={clients}
          name={title}
          group={conversation.kind === "group"}
          {...(show ? { show } : {})}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p
              className={cn(
                "truncate text-sm font-medium",
                conversation.unread > 0 && "text-ink-50",
              )}
            >
              {title}
            </p>
            <span className="flex shrink-0 items-center gap-1 text-[11px] text-ink-500">
              {menu.pinned ? <Pin className="size-3" aria-label="Fixada" /> : null}
              {last ? formatListTime(last.timestamp) : null}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {last?.encrypted ? <Lock className="size-3 shrink-0 text-ember-400/80" /> : null}
            <p className={cn("flex-1 truncate text-xs text-ink-400", typing && "text-brand-300")}>
              {typing ? "digitando…" : preview}
            </p>
            {conversation.unread > 0 ? (
              <span className="min-w-5 shrink-0 rounded-full bg-brand-500 px-1.5 text-center text-[11px] leading-5 font-semibold text-white">
                {conversation.unread}
              </span>
            ) : null}
          </div>
        </div>
      </button>
      {menu.menu}
    </>
  );
};

const ArchivedToggle = ({
  open,
  count,
  onToggle,
}: {
  open: boolean;
  count: number;
  onToggle: () => void;
}) => (
  <button
    onClick={onToggle}
    className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm text-ink-300 hover:bg-ink-800"
  >
    <span className="flex size-10 items-center justify-center rounded-full bg-ink-800 text-ink-400">
      {open ? <ArrowLeft className="size-4" /> : <Archive className="size-4" />}
    </span>
    <span className="flex-1">{open ? "Voltar às conversas" : "Arquivadas"}</span>
    {open ? null : <span className="text-xs text-ink-500">{count}</span>}
  </button>
);

export const ConversationList = () => {
  const conversations = useChatStore(
    useShallow((s) => sortConversations(s.conversations, s.pinned)),
  );
  const roster = useChatStore((s) => s.roster);
  const search = useUiStore((s) => s.search);
  const goContacts = useUiStore((s) => s.setSidebarTab);
  const archivedAt = useChatStore((s) => s.archived);
  const [showArchived, setShowArchived] = useState(false);
  const matching = conversations.filter((c) =>
    matchesSearch(search, c.id, roster.find((r) => r.jid === c.id)?.name),
  );
  const archived = matching.filter((c) => archivedAt[c.id] !== undefined);
  // Buscando, a arquivada aparece junto (é assim que se acha alguém que saiu da lista).
  // Sem arquivada sobrando, a tela volta sozinha para as conversas.
  const inArchive = showArchived && archived.length > 0;
  const visible = search.trim()
    ? matching
    : matching.filter((c) => (archivedAt[c.id] !== undefined) === inArchive);
  const selection = useListSelection();
  const selectedIds = [...selection.selected];
  // Todas já arquivadas: a ação é desarquivar.
  const action =
    selectedIds.length > 0 && selectedIds.every((id) => archivedAt[id] !== undefined)
      ? "unarchive"
      : "archive";
  const applySelection = () => {
    useChatStore.getState()[action](selectedIds);
    selection.cancel();
  };

  if (conversations.length === 0)
    return (
      <div className="flex flex-col items-center gap-3 px-6 pt-16 text-center text-sm text-ink-500">
        <MessageSquarePlus className="size-8 text-ink-600" />
        Nenhuma conversa aberta.
        <button
          onClick={() => goContacts("contacts")}
          className="text-brand-300 hover:text-brand-200"
        >
          Escolher um contato
        </button>
      </div>
    );

  return (
    <div className="flex flex-col gap-0.5">
      {selection.selecting ? (
        <ConversationSelectionBar
          count={selectedIds.length}
          action={action}
          onAction={applySelection}
          onCancel={selection.cancel}
        />
      ) : null}
      {archived.length > 0 && !search.trim() ? (
        <ArchivedToggle
          open={inArchive}
          count={archived.length}
          onToggle={() => setShowArchived((v) => !v)}
        />
      ) : null}
      {visible.map((c) => (
        <ConversationItem key={c.id} conversation={c} selection={selection} />
      ))}
    </div>
  );
};
