import {
  File as FileIcon,
  Image as ImageIcon,
  LogOut,
  Mic,
  Reply,
  SendHorizontal,
  Users,
  Video,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { formatListTime, formatMessageTime } from "@core/chat/preview";
import type { ExternalProvider, SidecarChat, SidecarMessage } from "@core/sidecar/sidecarTypes";
import { Avatar } from "@components/ui/Avatar";
import { IconButton } from "@components/ui/Button";
import { cn } from "@lib/cn";
import { useProviderStore } from "@stores/useProviderStore";
import { RichText } from "@features/chat/RichText";
import { logoutProvider, markProviderRead } from "@features/providers/providerService";
import {
  useProviderMessages,
  useSendProviderMessage,
} from "@features/providers/useProviderMessages";

const NO_MESSAGES: SidecarMessage[] = [];
const PROVIDER_NAME: Record<ExternalProvider, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};

const MEDIA_ICON: Record<NonNullable<SidecarMessage["media"]>["kind"], React.ReactNode> = {
  image: <ImageIcon className="size-4" />,
  sticker: <ImageIcon className="size-4" />,
  audio: <Mic className="size-4" />,
  video: <Video className="size-4" />,
  document: <FileIcon className="size-4" />,
};

const MEDIA_LABEL: Record<NonNullable<SidecarMessage["media"]>["kind"], string> = {
  image: "Imagem",
  sticker: "Figurinha",
  audio: "Áudio",
  video: "Vídeo",
  document: "Documento",
};

const previewOf = (message?: SidecarMessage) =>
  message?.text ?? (message?.media ? MEDIA_LABEL[message.media.kind] : "");

const ChatItem = ({ provider, chat }: { provider: ExternalProvider; chat: SidecarChat }) => {
  const active = useProviderStore((s) => s.activeChat[provider] === chat.id);
  const open = useProviderStore((s) => s.openChat);
  return (
    <button
      onClick={() => open(provider, chat.id)}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-ink-800",
        active && "bg-gradient-to-r from-brand-500/15 to-transparent",
      )}
    >
      <Avatar jid={`${provider}:${chat.id}`} name={chat.title} group={chat.kind !== "direct"} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className={cn("truncate text-sm font-medium", chat.unread > 0 && "text-white")}>
            {chat.title}
          </p>
          {chat.lastMessage ? (
            <span className="shrink-0 text-[11px] text-ink-500">
              {formatListTime(chat.lastMessage.timestamp)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <p className="flex-1 truncate text-xs text-ink-400">
            {chat.lastMessage?.fromMe ? "Você: " : ""}
            {previewOf(chat.lastMessage)}
          </p>
          {chat.unread > 0 ? (
            <span className="min-w-5 rounded-full bg-brand-500 px-1.5 text-center text-[11px] leading-5 font-semibold text-white">
              {chat.unread}
            </span>
          ) : null}
        </div>
      </div>
    </button>
  );
};

const ChatList = ({ provider }: { provider: ExternalProvider }) => {
  const order = useProviderStore((s) => s.data[provider].chatOrder);
  const chats = useProviderStore((s) => s.data[provider].chats);
  const account = useProviderStore((s) => s.data[provider].status.account);
  const [search, setSearch] = useState("");
  const term = search.trim().toLocaleLowerCase("pt-BR");
  const visible = order
    .map((id) => chats[id])
    .filter(
      (c): c is SidecarChat => !!c && (!term || c.title.toLocaleLowerCase("pt-BR").includes(term)),
    );

  return (
    <aside className="flex w-[320px] shrink-0 flex-col border-r border-ink-800 bg-ink-900">
      <div className="px-4 pt-5 pb-3">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight">{PROVIDER_NAME[provider]}</h1>
            {account ? <p className="truncate text-xs text-ink-500">{account.name}</p> : null}
          </div>
          <IconButton onClick={() => void logoutProvider(provider)} title="Desconectar">
            <LogOut className="size-4" />
          </IconButton>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar conversa"
          className="selectable h-9 w-full rounded-xl bg-ink-800 px-3 text-sm placeholder:text-ink-500 outline-none focus:ring-2 focus:ring-brand-500/30"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {visible.length === 0 ? (
          <p className="px-6 pt-16 text-center text-sm text-ink-500">
            As conversas aparecem aqui conforme chegam.
          </p>
        ) : null}
        {visible.map((c) => (
          <ChatItem key={c.id} provider={provider} chat={c} />
        ))}
      </div>
    </aside>
  );
};

const Bubble = ({
  message,
  group,
  onReply,
}: {
  message: SidecarMessage;
  group: boolean;
  onReply: () => void;
}) => (
  <div
    className={cn(
      "group flex items-end gap-2 px-6 py-0.5",
      message.fromMe ? "flex-row-reverse" : "flex-row",
    )}
  >
    <div
      className={cn(
        "flex max-w-[min(640px,72%)] flex-col",
        message.fromMe ? "items-end" : "items-start",
      )}
    >
      {group && !message.fromMe ? (
        <span className="mb-0.5 ml-3 text-xs font-medium text-brand-300">{message.senderName}</span>
      ) : null}
      <div
        className={cn(
          "rounded-2xl px-3.5 py-2 text-[14.5px] leading-relaxed",
          message.fromMe
            ? "bg-gradient-to-br from-brand-500 to-brand-600 text-white"
            : "bg-ink-800 text-ink-100",
        )}
      >
        {message.replyTo ? (
          <div
            className={cn(
              "mb-1.5 rounded-lg border-l-2 px-2.5 py-1 text-xs",
              message.fromMe
                ? "border-white/60 bg-black/15"
                : "border-brand-400 bg-black/20 text-ink-300",
            )}
          >
            <p className="line-clamp-2">{message.replyTo.text ?? "Mensagem respondida"}</p>
          </div>
        ) : null}
        {message.media ? (
          <p className="flex items-center gap-2 opacity-90">
            {MEDIA_ICON[message.media.kind]}
            {message.media.fileName ?? MEDIA_LABEL[message.media.kind]}
          </p>
        ) : null}
        {message.text ? <RichText text={message.text} /> : null}
      </div>
      <span className="mt-0.5 px-1 text-[11px] text-ink-500">
        {formatMessageTime(message.timestamp)}
      </span>
    </div>
    <button
      onClick={onReply}
      title="Responder"
      className="mb-5 flex size-7 items-center justify-center rounded-full text-ink-500 opacity-0 group-hover:opacity-100 hover:bg-ink-800 hover:text-ink-100"
    >
      <Reply className="size-4" />
    </button>
  </div>
);

const Conversation = ({ provider, chat }: { provider: ExternalProvider; chat: SidecarChat }) => {
  const messages = useProviderStore((s) => s.data[provider].messages[chat.id] ?? NO_MESSAGES);
  const history = useProviderMessages(provider, chat.id);
  const send = useSendProviderMessage(provider);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<SidecarMessage>();
  const [notice, setNotice] = useState<string>();
  const scrollRef = useRef<HTMLDivElement>(null);
  const last = messages.at(-1);
  const group = chat.kind !== "direct";

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last?.id]);

  useEffect(() => {
    if (last && !last.fromMe) void markProviderRead(provider, chat.id, last.id);
  }, [provider, chat.id, last]);

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    setNotice(undefined);
    send.mutate(
      { chatId: chat.id, text: body, ...(replyTo ? { replyToId: replyTo.id } : {}) },
      { onError: (e) => setNotice(e.message) },
    );
    setText("");
    setReplyTo(undefined);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    submit();
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-ink-800 bg-ink-900/70 px-6">
        <Avatar jid={`${provider}:${chat.id}`} name={chat.title} group={group} />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold">{chat.title}</p>
          <p className="flex items-center gap-1 text-xs text-ink-400">
            {group ? <Users className="size-3" /> : null}
            {PROVIDER_NAME[provider]}
          </p>
        </div>
      </header>
      <div
        ref={scrollRef}
        onScroll={(e) =>
          e.currentTarget.scrollTop < 200 &&
          history.hasNextPage &&
          !history.isFetchingNextPage &&
          void history.fetchNextPage()
        }
        className="min-h-0 flex-1 overflow-y-auto py-4"
      >
        {messages.map((m) => (
          <Bubble key={m.id} message={m} group={group} onReply={() => setReplyTo(m)} />
        ))}
      </div>
      <div className="shrink-0 px-6 pt-2 pb-5">
        {replyTo ? (
          <div className="mb-2 flex items-center gap-3 rounded-2xl border border-ink-750 bg-ink-850 px-4 py-2">
            <p className="min-w-0 flex-1 truncate border-l-2 border-brand-400 pl-3 text-xs text-ink-400">
              {previewOf(replyTo)}
            </p>
            <IconButton onClick={() => setReplyTo(undefined)} aria-label="Cancelar resposta">
              <X className="size-4" />
            </IconButton>
          </div>
        ) : null}
        {notice ? (
          <p className="mb-2 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-300">{notice}</p>
        ) : null}
        <div className="flex items-end gap-1 rounded-3xl border border-ink-750 bg-ink-850 p-1.5 focus-within:border-brand-500/60">
          <textarea
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={`Mensagem no ${PROVIDER_NAME[provider]}`}
            className="selectable max-h-60 min-h-9 flex-1 resize-none bg-transparent px-3 py-2 text-[14.5px] outline-none placeholder:text-ink-500"
          />
          <button
            onClick={submit}
            disabled={!text.trim()}
            aria-label="Enviar"
            className="flex size-10 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 text-white disabled:from-ink-700 disabled:to-ink-700 disabled:text-ink-500"
          >
            <SendHorizontal className="size-4" />
          </button>
        </div>
      </div>
    </section>
  );
};

export const ProviderChat = ({ provider }: { provider: ExternalProvider }) => {
  const activeId = useProviderStore((s) => s.activeChat[provider]);
  const chat = useProviderStore((s) => (activeId ? s.data[provider].chats[activeId] : undefined));
  const empty = useMemo(
    () => (
      <div className="flex flex-1 items-center justify-center text-sm text-ink-500">
        Escolha uma conversa do {PROVIDER_NAME[provider]}.
      </div>
    ),
    [provider],
  );
  return (
    <>
      <ChatList provider={provider} />
      {chat ? <Conversation key={chat.id} provider={provider} chat={chat} /> : empty}
    </>
  );
};
