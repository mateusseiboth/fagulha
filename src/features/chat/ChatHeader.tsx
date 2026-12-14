import { summarizePresence } from "@core/chat/contacts";
import { PRESENCE_LABEL } from "@core/chat/preview";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { Images, Search } from "lucide-react";
import { Avatar } from "@components/ui/Avatar";
import { IconButton } from "@components/ui/Button";
import { useUiStore } from "@stores/useUiStore";
import { useChatStore } from "@stores/useChatStore";
import { useContactClients } from "@features/sidebar/useContactClients";
import { LockToggle } from "@features/chat/LockToggle";
import { useConversationTitle } from "@features/sidebar/useConversationTitle";

const useSubtitle = (id: string, kind: ConversationKind) =>
  useChatStore((s) => {
    if (s.chatStates[id] === "composing") return "digitando…";
    if (kind === "group") return `${Object.keys(s.occupants[id] ?? {}).length} na sala`;
    const status = Object.values(s.presences[id] ?? {}).find((p) => p.status)?.status;
    const show = PRESENCE_LABEL[summarizePresence(s.presences, id)];
    return status ? `${show} · ${status}` : show;
  });

export const ChatHeader = ({
  conversationId,
  kind,
}: {
  conversationId: string;
  kind: ConversationKind;
}) => {
  const title = useConversationTitle(conversationId);
  const subtitle = useSubtitle(conversationId, kind);
  const clients = useContactClients(conversationId);
  const searchOpen = useUiStore((s) => s.searchOpen);
  const setSearchOpen = useUiStore((s) => s.setSearchOpen);
  const galleryOpen = useUiStore((s) => s.galleryOpen);
  const toggleGallery = useUiStore((s) => s.toggleGallery);
  const show = useChatStore((s) =>
    kind === "direct" ? summarizePresence(s.presences, conversationId) : undefined,
  );
  const openContactCard = useUiStore((s) => s.openContactCard);
  const canOpenCard = kind === "direct";

  return (
    <header className="relative z-20 flex h-16 shrink-0 items-center gap-3 border-b border-ink-800 bg-ink-900/70 px-6 backdrop-blur-xl">
      <button
        onClick={() => openContactCard(conversationId)}
        disabled={!canOpenCard}
        title={canOpenCard ? "Ver ficha do contato" : undefined}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left enabled:hover:opacity-90"
      >
        <Avatar
          jid={conversationId}
          clients={clients}
          name={title}
          group={kind === "group"}
          {...(show ? { show } : {})}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{title}</p>
          <p className="truncate text-xs text-ink-400">{subtitle}</p>
        </div>
      </button>
      <IconButton
        onClick={() => setSearchOpen(!searchOpen)}
        active={searchOpen}
        title="Buscar na conversa (Ctrl+F)"
      >
        <Search className="size-4" />
      </IconButton>
      <IconButton onClick={toggleGallery} active={galleryOpen} title="Mídia, documentos e links">
        <Images className="size-4" />
      </IconButton>
      <LockToggle conversationId={conversationId} kind={kind} />
    </header>
  );
};
