import { Forward, MoreHorizontal, Pencil, Reply, SmilePlus, Trash2 } from "lucide-react";
import { useState } from "react";
import { QUICK_REACTIONS } from "@core/chat/messageReactions";
import type { ExternalProvider, SidecarChat, SidecarMessage } from "@core/sidecar/sidecarTypes";
import { ContextMenu, type MenuItem } from "@components/ui/ContextMenu";
import { Dialog } from "@components/ui/Dialog";
import { useProviderStore } from "@stores/useProviderStore";
import { ProviderAvatar } from "@features/providers/ProviderAvatar";
import { deleteMessage, forwardMessage, reactToMessage } from "@features/providers/providerService";

const ForwardDialog = ({
  provider,
  message,
  onClose,
}: {
  provider: ExternalProvider;
  message: SidecarMessage;
  onClose: () => void;
}) => {
  const order = useProviderStore((s) => s.data[provider].chatOrder);
  const chats = useProviderStore((s) => s.data[provider].chats);
  const [error, setError] = useState<string>();
  const send = async (chat: SidecarChat) => {
    try {
      await forwardMessage(provider, message.chatId, message.id, chat.id);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Dialog open onClose={onClose} title="Encaminhar para">
      {error ? (
        <p className="mb-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>
      ) : null}
      <div className="max-h-96 overflow-y-auto">
        {order
          .map((id) => chats[id])
          .filter((c): c is SidecarChat => !!c)
          .map((chat) => (
            <button
              key={chat.id}
              onClick={() => void send(chat)}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-ink-800"
            >
              <ProviderAvatar provider={provider} chat={chat} size="sm" />
              <span className="truncate text-sm">{chat.title || "Sem nome"}</span>
            </button>
          ))}
      </div>
    </Dialog>
  );
};

/** Ações ao passar o mouse na mensagem: reagir, responder e o menu (encaminhar, editar, apagar). */
export const MessageActions = ({
  provider,
  message,
  onReply,
  onEdit,
}: {
  provider: ExternalProvider;
  message: SidecarMessage;
  onReply: () => void;
  onEdit: () => void;
}) => {
  const [reactions, setReactions] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [forwarding, setForwarding] = useState(false);
  const [error, setError] = useState<string>();
  const attempt = (task: Promise<unknown>) => void task.catch((e: Error) => setError(e.message));

  const items: MenuItem[] = [
    { label: "Responder", icon: <Reply className="size-4" />, onSelect: onReply },
    {
      label: "Encaminhar",
      icon: <Forward className="size-4" />,
      onSelect: () => setForwarding(true),
    },
    ...(message.fromMe && message.text
      ? [{ label: "Editar", icon: <Pencil className="size-4" />, onSelect: onEdit }]
      : []),
    {
      label: "Apagar para mim",
      icon: <Trash2 className="size-4" />,
      onSelect: () => attempt(deleteMessage(provider, message.chatId, message.id, false)),
    },
    ...(message.fromMe
      ? [
          {
            label: "Apagar para todos",
            icon: <Trash2 className="size-4" />,
            danger: true,
            onSelect: () => attempt(deleteMessage(provider, message.chatId, message.id, true)),
          },
        ]
      : []),
  ];

  return (
    <div className="relative flex items-center gap-0.5 self-center opacity-0 transition-opacity group-hover:opacity-100">
      <button
        onClick={() => setReactions((v) => !v)}
        title="Reagir"
        className="flex size-7 items-center justify-center rounded-full text-ink-500 hover:bg-ink-800 hover:text-ink-100"
      >
        <SmilePlus className="size-4" />
      </button>
      <button
        onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}
        title="Mais"
        className="flex size-7 items-center justify-center rounded-full text-ink-500 hover:bg-ink-800 hover:text-ink-100"
      >
        <MoreHorizontal className="size-4" />
      </button>
      {reactions ? (
        <div className="absolute bottom-9 z-30 flex gap-1 rounded-full border border-ink-700 bg-ink-850 p-1 shadow-xl">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              onClick={() => {
                setReactions(false);
                attempt(reactToMessage(provider, message.chatId, message.id, emoji));
              }}
              className="flex size-8 items-center justify-center rounded-full text-lg hover:scale-125 hover:bg-ink-750"
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : null}
      {menu ? (
        <ContextMenu items={items} position={menu} onClose={() => setMenu(undefined)} />
      ) : null}
      {forwarding ? (
        <ForwardDialog provider={provider} message={message} onClose={() => setForwarding(false)} />
      ) : null}
      {error ? (
        <span className="absolute top-8 right-0 z-30 w-48 rounded-lg bg-red-500/90 px-2 py-1 text-[11px] text-white">
          {error}
        </span>
      ) : null}
    </div>
  );
};
