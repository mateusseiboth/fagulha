import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  BellOff,
  Check,
  CheckCheck,
  Forward,
  Images,
  ListChecks,
  LogOut,
  Search,
  Users,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { pickReadTarget } from "@core/sidecar/readTarget";
import { collectProviderLinks, searchProviderMessages } from "@core/sidecar/providerMedia";
import { isMuted } from "@core/sidecar/providerReducer";
import { formatListTime, formatMessageTime } from "@core/chat/preview";
import type { CopiedMessage } from "@core/chat/copiedMessages";
import type {
  ExternalProvider,
  MediaKind,
  SidecarChat,
  SidecarMessage,
} from "@core/sidecar/sidecarTypes";
import { IconButton } from "@components/ui/Button";
import { ContextMenu } from "@components/ui/ContextMenu";
import { cn } from "@lib/cn";
import { copyIdProps, useCopyWithSender } from "@hooks/useCopyWithSender";
import { useEscapeToClose } from "@hooks/useEscapeToClose";
import { useListSelection, type ListSelection } from "@hooks/useListSelection";
import { useJumpToBottom } from "@hooks/useJumpToBottom";
import { JumpToBottomButton } from "@features/chat/JumpToBottomButton";
import {
  ConversationSelectionBar,
  SelectionMark,
} from "@features/sidebar/ConversationSelectionBar";
import { platform } from "@lib/platform";
import { useComposerStore } from "@stores/useComposerStore";
import { useProviderStore } from "@stores/useProviderStore";
import { RichText } from "@features/chat/RichText";
import { ProviderAvatar } from "@features/providers/ProviderAvatar";
import { composerKey } from "@features/providers/composerKey";
import { ProviderComposer } from "@features/providers/ProviderComposer";
import { ProviderMedia } from "@features/providers/ProviderMedia";
import {
  archiveProviderChat,
  logoutProvider,
  markProviderRead,
  subscribePresence,
} from "@features/providers/providerService";
import { MessageActions } from "@features/providers/MessageActions";
import { EditBox } from "@features/chat/EditBox";
import { useEditMessage } from "@features/providers/useEditMessage";
import { describeContactStatus } from "@core/sidecar/providerPresence";
import { openProviderMedia } from "@features/providers/providerViewer";
import { useProviderMessages } from "@features/providers/useProviderMessages";

const NO_MESSAGES: SidecarMessage[] = [];
const KEEP_WHEN_HIDDEN = 60;
const PROVIDER_NAME: Record<ExternalProvider, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};

const MEDIA_LABEL: Record<MediaKind, string> = {
  image: "📷 Foto",
  sticker: "Figurinha",
  audio: "🎵 Áudio",
  voice: "🎤 Mensagem de voz",
  video: "🎬 Vídeo",
  document: "📎 Documento",
};

const previewOf = (m?: SidecarMessage) =>
  m?.text ?? m?.media?.caption ?? (m?.media ? MEDIA_LABEL[m.media.kind] : "");

const titleOf = (chat: SidecarChat) => chat.title || "Sem nome";

const isIncoming = (message: SidecarMessage) => !message.fromMe;

/** Quanto tempo a mensagem citada fica destacada depois do clique na citação. */
const JUMP_HIGHLIGHT_MS = 4000;

/** Mensagem como ela vai para a área de transferência quando a cópia passa por várias. */
const toCopiedMessage = (
  message: SidecarMessage,
  chat: SidecarChat,
  myName: string,
): CopiedMessage => ({
  timestamp: message.timestamp,
  sender: message.fromMe ? myName : message.senderName || titleOf(chat),
  text: message.deleted ? "Mensagem apagada" : previewOf(message),
});

/** "digitando…", "online" ou "visto por último…": refaz a conta a cada 5 s (o digitando expira). */
const useContactStatus = (provider: ExternalProvider, chat: SidecarChat) => {
  const typing = useProviderStore((s) => s.typing[provider][chat.id]);
  const presence = useProviderStore((s) => s.presence[provider][chat.id]);
  const [now, setNow] = useState(() => performance.timeOrigin + performance.now());
  // Relógio só enquanto alguém está digitando (para o aviso expirar). Antes cada uma das centenas
  // de conversas da lista tinha um relógio próprio redesenhando a cada 5 s.
  useEffect(() => {
    if (!typing) return;
    const timer = window.setInterval(
      () => setNow(performance.timeOrigin + performance.now()),
      5000,
    );
    return () => window.clearInterval(timer);
  }, [typing]);
  return describeContactStatus({
    ...(typing ? { typing } : {}),
    ...(presence ? { presence } : {}),
    now: Math.max(now, typing?.at ?? 0),
    group: chat.kind !== "direct",
  });
};

const STATUS_TICKS: Record<NonNullable<SidecarMessage["status"]>, React.ReactNode> = {
  sent: <Check className="size-3.5" />,
  delivered: <CheckCheck className="size-3.5" />,
  read: <CheckCheck className="size-3.5 text-sky-400" />,
};

const groupReactions = (message: SidecarMessage) =>
  [...Map.groupBy(message.reactions ?? [], (r) => r.emoji).entries()].map(([emoji, list]) => ({
    emoji,
    count: list.length,
    mine: list.some((r) => r.fromMe),
  }));

// ── Lista lateral ────────────────────────────────────────────────────────────────

/** Botão direito na conversa: arquivar ou desarquivar na conta, ou selecionar várias. */
const useArchiveMenu = (
  provider: ExternalProvider,
  chat: SidecarChat,
  onSelectMany: () => void,
) => {
  const [position, setPosition] = useState<{ x: number; y: number }>();
  const close = useCallback(() => setPosition(undefined), []);
  const open = (event: MouseEvent) => {
    event.preventDefault();
    setPosition({ x: event.clientX, y: event.clientY });
  };
  const archived = !!chat.archived;
  const menu = position ? (
    <ContextMenu
      position={position}
      onClose={close}
      items={[
        {
          label: archived ? "Desarquivar" : "Arquivar",
          icon: archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />,
          onSelect: () => void archiveProviderChat(provider, chat.id, !archived),
        },
        {
          label: "Selecionar conversas",
          icon: <ListChecks className="size-4" />,
          onSelect: onSelectMany,
        },
      ]}
    />
  ) : null;
  return { open, menu };
};

const ChatItem = ({
  provider,
  chat,
  selection,
}: {
  provider: ExternalProvider;
  chat: SidecarChat;
  selection: ListSelection;
}) => {
  const active = useProviderStore((s) => s.activeChat[provider] === chat.id);
  const status = useContactStatus(provider, chat);
  const open = useProviderStore((s) => s.openChat);
  const archiveMenu = useArchiveMenu(provider, chat, () => selection.start(chat.id));
  const checked = selection.selected.has(chat.id);
  const onClick = () => (selection.selecting ? selection.toggle(chat.id) : open(provider, chat.id));
  return (
    <>
      <button
        onClick={onClick}
        onContextMenu={archiveMenu.open}
        className={cn(
          "flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-ink-800",
          active && "bg-gradient-to-r from-brand-500/15 to-transparent",
          checked && "bg-brand-500/10",
        )}
      >
        {selection.selecting ? <SelectionMark checked={checked} /> : null}
        <ProviderAvatar provider={provider} chat={chat} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className={cn("truncate text-sm font-medium", chat.unread > 0 && "text-ink-50")}>
              {titleOf(chat)}
            </p>
            {chat.lastMessage ? (
              <span className="shrink-0 text-[11px] text-ink-500">
                {formatListTime(chat.lastMessage.timestamp)}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <p
              className={cn(
                "flex-1 truncate text-xs text-ink-400",
                status?.endsWith("…") && "text-brand-300",
              )}
            >
              {status?.endsWith("…")
                ? status
                : `${chat.lastMessage?.fromMe ? "Você: " : ""}${previewOf(chat.lastMessage)}`}
            </p>
            {isMuted(chat) ? (
              <BellOff className="size-3.5 shrink-0 text-ink-500" aria-label="Silenciada" />
            ) : null}
            {chat.unread > 0 ? (
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold",
                  isMuted(chat) ? "bg-ink-700 text-ink-300" : "bg-brand-500 text-white",
                )}
              >
                {chat.unread > 999 ? "999+" : chat.unread}
              </span>
            ) : null}
          </div>
        </div>
      </button>
      {archiveMenu.menu}
    </>
  );
};

/**
 * Lista virtualizada: só as conversas visíveis existem na tela. Com 300+ conversas, todas as fotos
 * (640x640 no WhatsApp) eram decodificadas de uma vez e a tela passava de 360 MB.
 */
const VirtualChats = ({
  provider,
  chats,
  scrollElement,
  selection,
}: {
  provider: ExternalProvider;
  chats: SidecarChat[];
  scrollElement: HTMLDivElement | null;
  selection: ListSelection;
}) => {
  // oxlint-disable-next-line react/incompatible-library -- sem React Compiler; ver MessageList
  const virtualizer = useVirtualizer({
    count: chats.length,
    getScrollElement: () => scrollElement,
    estimateSize: () => 66,
    getItemKey: (i) => chats[i]?.id ?? i,
    overscan: 6,
  });
  return (
    <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((row) => {
        const chat = chats[row.index];
        if (!chat) return null;
        return (
          <div
            key={row.key}
            className="absolute top-0 left-0 w-full"
            style={{ transform: `translateY(${row.start}px)`, height: row.size }}
          >
            <ChatItem provider={provider} chat={chat} selection={selection} />
          </div>
        );
      })}
    </div>
  );
};

const ChatList = ({ provider }: { provider: ExternalProvider }) => {
  // Estado, não ref: a lista virtual é desenhada antes do ref existir e ficava vazia até algo
  // mudar (ir nas arquivadas e voltar). Com estado, desenha de novo quando a área aparece.
  const [listElement, setListElement] = useState<HTMLDivElement | null>(null);
  const order = useProviderStore((s) => s.data[provider].chatOrder);
  const chats = useProviderStore((s) => s.data[provider].chats);
  const account = useProviderStore((s) => s.data[provider].status.account);
  const [search, setSearch] = useState("");
  const term = search.trim().toLocaleLowerCase("pt-BR");
  const [showArchived, setShowArchived] = useState(false);
  const matching = order
    .map((id) => chats[id])
    .filter(
      (c): c is SidecarChat =>
        !!c && (!term || titleOf(c).toLocaleLowerCase("pt-BR").includes(term)),
    );
  const archived = matching.filter((c) => c.archived);
  const visible = matching.filter((c) => !!c.archived === showArchived);
  const selection = useListSelection();
  const selectedIds = [...selection.selected];
  // Todas já arquivadas: a ação é desarquivar.
  const action =
    selectedIds.length > 0 && selectedIds.every((id) => chats[id]?.archived)
      ? "unarchive"
      : "archive";
  const applySelection = () => {
    selectedIds.forEach((id) => void archiveProviderChat(provider, id, action === "archive"));
    selection.cancel();
  };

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
      <div ref={setListElement} className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {selection.selecting ? (
          <ConversationSelectionBar
            count={selectedIds.length}
            action={action}
            onAction={applySelection}
            onCancel={selection.cancel}
          />
        ) : null}
        {archived.length > 0 ? (
          <button
            onClick={() => setShowArchived((v) => !v)}
            className="mb-1 flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm text-ink-300 hover:bg-ink-800"
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-ink-800 text-ink-400">
              {showArchived ? <ArrowLeft className="size-4" /> : <Archive className="size-4" />}
            </span>
            <span className="flex-1">{showArchived ? "Voltar às conversas" : "Arquivadas"}</span>
            {showArchived ? null : <span className="text-xs text-ink-500">{archived.length}</span>}
          </button>
        ) : null}
        {visible.length === 0 ? (
          <p className="px-6 pt-16 text-center text-sm text-ink-500">
            As conversas aparecem aqui conforme chegam.
          </p>
        ) : null}
        <VirtualChats
          provider={provider}
          chats={visible}
          scrollElement={listElement}
          selection={selection}
        />
      </div>
    </aside>
  );
};

// ── Mensagens ────────────────────────────────────────────────────────────────────

const BARE_KINDS = new Set<MediaKind>(["sticker"]);

const Bubble = ({
  provider,
  message,
  group,
  focused,
  onReply,
  onJump,
}: {
  provider: ExternalProvider;
  message: SidecarMessage;
  group: boolean;
  focused: boolean;
  onReply: () => void;
  onJump: () => void;
}) => {
  const bare = !!message.media && BARE_KINDS.has(message.media.kind) && !message.text;
  const [editing, setEditing] = useState(false);
  const saveEdit = useEditMessage(provider);
  const reactions = groupReactions(message);
  return (
    <div
      id={`pm-${message.id}`}
      {...copyIdProps(message.id)}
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
          <span className="mb-0.5 ml-3 text-xs font-medium text-brand-300">
            {message.senderName}
          </span>
        ) : null}
        <div
          className={cn(
            "text-[14.5px] leading-relaxed",
            !bare && "rounded-2xl px-3.5 py-2",
            !bare &&
              (message.fromMe
                ? "scheme-dark bg-gradient-to-br from-brand-500 to-brand-600 text-white"
                : "bg-ink-800 text-ink-100"),
            focused && "ring-2 ring-ember-400 ring-offset-2 ring-offset-ink-950",
          )}
        >
          {message.replyTo ? (
            <button
              type="button"
              title="Ir para a mensagem"
              onClick={onJump}
              className={cn(
                "mb-1.5 block w-full cursor-pointer rounded-lg border-l-2 px-2.5 py-1 text-left text-xs hover:brightness-110",
                message.fromMe
                  ? "border-white/60 bg-well"
                  : "border-brand-400 bg-well text-ink-300",
              )}
            >
              <p className="line-clamp-2">{message.replyTo.text ?? "Mensagem respondida"}</p>
            </button>
          ) : null}
          {message.forwarded ? (
            <p className="mb-1 flex items-center gap-1 text-[11px] italic opacity-70">
              <Forward className="size-3" /> Encaminhada
            </p>
          ) : null}
          {message.deleted ? <p className="italic opacity-70">Mensagem apagada</p> : null}
          {!message.deleted && message.media ? (
            <ProviderMedia provider={provider} message={message} />
          ) : null}
          {!message.deleted && message.text && !editing ? <RichText text={message.text} /> : null}
          {editing ? (
            <EditBox
              initial={message.text ?? ""}
              onSave={(text) => saveEdit(message, text)}
              onClose={() => setEditing(false)}
            />
          ) : null}
        </div>
        {reactions.length > 0 ? (
          <div className="-mt-1.5 flex gap-1 px-2">
            {reactions.map((r) => (
              <span
                key={r.emoji}
                className={cn(
                  "rounded-full border border-ink-700 bg-ink-850 px-1.5 text-xs",
                  r.mine && "border-brand-500/60",
                )}
              >
                {r.emoji}
                {r.count > 1 ? ` ${r.count}` : ""}
              </span>
            ))}
          </div>
        ) : null}
        <span className="mt-0.5 flex items-center gap-1 px-1 text-[11px] text-ink-500">
          {message.edited ? "editada · " : ""}
          {formatMessageTime(message.timestamp)}
          {message.fromMe && message.status ? STATUS_TICKS[message.status] : null}
        </span>
      </div>
      {message.deleted ? null : (
        <MessageActions
          provider={provider}
          message={message}
          onReply={onReply}
          onEdit={() => setEditing(true)}
        />
      )}
    </div>
  );
};

// ── Galeria e busca ──────────────────────────────────────────────────────────────

const VISUAL = new Set<MediaKind>(["image", "video"]);

type GalleryTab = "media" | "docs" | "links";

const ProviderGallery = ({
  provider,
  messages,
  onClose,
}: {
  provider: ExternalProvider;
  messages: SidecarMessage[];
  onClose: () => void;
}) => {
  const [tab, setTab] = useState<GalleryTab>("media");
  const media = messages.filter((m) => m.media && VISUAL.has(m.media.kind)).toReversed();
  const docs = messages
    .filter((m) => m.media && !VISUAL.has(m.media.kind) && m.media.kind !== "sticker")
    .toReversed();
  const links = useMemo(() => collectProviderLinks(messages), [messages]);

  const TABS: Record<GalleryTab, { label: string; render: () => React.ReactNode }> = {
    media: {
      label: "Mídia",
      render: () => (
        <div className="grid grid-cols-3 gap-1.5 p-3">
          {media.map((m) => {
            const src = m.media?.path
              ? platform.fileUrl(m.media.path)
              : m.media?.thumbnail
                ? `data:image/jpeg;base64,${m.media.thumbnail}`
                : undefined;
            return (
              <button
                key={m.id}
                onClick={() => void openProviderMedia(provider, m)}
                className="aspect-square overflow-hidden rounded-lg bg-ink-800"
              >
                {src ? (
                  <img src={src} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                  <span className="text-xs text-ink-500">{MEDIA_LABEL[m.media!.kind]}</span>
                )}
              </button>
            );
          })}
        </div>
      ),
    },
    docs: {
      label: "Documentos",
      render: () => (
        <div className="flex flex-col gap-0.5 p-2">
          {docs.map((m) => (
            <button
              key={m.id}
              onClick={() => void openProviderMedia(provider, m)}
              className="rounded-xl px-3 py-2.5 text-left text-sm hover:bg-ink-800"
            >
              {m.media?.fileName ?? MEDIA_LABEL[m.media!.kind]}
            </button>
          ))}
        </div>
      ),
    },
    links: {
      label: "Links",
      render: () => (
        <div className="flex flex-col gap-0.5 p-2">
          {links.map((l) => (
            <button
              key={l.url}
              onClick={() => void platform.openUrl(l.url)}
              className="truncate rounded-xl px-3 py-2.5 text-left text-sm text-sky-200 hover:bg-ink-800"
            >
              {l.url.replace(/^https?:\/\//, "")}
            </button>
          ))}
        </div>
      ),
    },
  };

  return (
    <aside className="flex w-[340px] shrink-0 flex-col border-l border-ink-800 bg-ink-900">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-ink-800 px-4">
        <p className="text-sm font-semibold">Mídia, documentos e links</p>
        <IconButton onClick={onClose} aria-label="Fechar">
          <X className="size-4" />
        </IconButton>
      </header>
      <div className="m-3 flex gap-1 rounded-xl bg-ink-850 p-1">
        {(Object.keys(TABS) as GalleryTab[]).map((id) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn(
              "flex-1 rounded-lg py-1.5 text-xs font-medium text-ink-400",
              tab === id && "bg-ink-750 text-ink-100",
            )}
          >
            {TABS[id].label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{TABS[tab].render()}</div>
    </aside>
  );
};

const SearchBar = ({
  messages,
  onFocus,
  onClose,
}: {
  messages: SidecarMessage[];
  onFocus: (id?: string) => void;
  onClose: () => void;
}) => {
  const [term, setTerm] = useState("");
  const [position, setPosition] = useState(0);
  const results = useMemo(
    () => searchProviderMessages(messages, term).toReversed(),
    [messages, term],
  );
  const current = Math.min(position, Math.max(results.length - 1, 0));
  useEffect(() => onFocus(results[current]), [results, current, onFocus]);
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-ink-800 bg-ink-900/80 px-6 py-2">
      <Search className="size-4 text-ink-500" />
      <input
        autoFocus
        value={term}
        onChange={(e) => {
          setTerm(e.target.value);
          setPosition(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results.length > 0) setPosition((p) => (p + 1) % results.length);
          if (e.key !== "Escape") return;
          e.preventDefault();
          onClose();
        }}
        placeholder="Buscar nesta conversa"
        className="selectable h-8 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-500"
      />
      <span className="text-xs text-ink-500 tabular-nums">
        {term.trim() ? `${results.length === 0 ? 0 : current + 1} de ${results.length}` : ""}
      </span>
      <IconButton onClick={onClose} title="Fechar">
        <X className="size-4" />
      </IconButton>
    </div>
  );
};

// ── Conversa ─────────────────────────────────────────────────────────────────────

const Conversation = ({ provider, chat }: { provider: ExternalProvider; chat: SidecarChat }) => {
  const messages = useProviderStore((s) => s.data[provider].messages[chat.id] ?? NO_MESSAGES);
  const history = useProviderMessages(provider, chat.id);
  const [replyTo, setReplyTo] = useState<SidecarMessage>();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusId, setFocusId] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const last = messages.at(-1);
  const group = chat.kind !== "direct";
  const myName = useProviderStore((s) => s.data[provider].status.account?.name ?? "Você");
  const status = useContactStatus(provider, chat);

  // Esc fecha uma coisa por vez, como no WhatsApp Web: resposta, busca, galeria e, por fim, a conversa.
  const closeOneStep = useCallback(() => {
    const steps = [
      { when: !!replyTo, run: () => setReplyTo(undefined) },
      { when: searchOpen, run: () => setSearchOpen(false) },
      { when: galleryOpen, run: () => setGalleryOpen(false) },
      { when: true, run: () => useProviderStore.getState().openChat(provider, undefined) },
    ];
    steps.find((step) => step.when)?.run();
  }, [replyTo, searchOpen, galleryOpen, provider]);
  useEscapeToClose(closeOneStep);

  const onCopy = useCopyWithSender(
    useCallback(
      (id: string) => {
        const message = messages.find((m) => m.id === id);
        return message ? toCopiedMessage(message, chat, myName) : undefined;
      },
      [messages, chat, myName],
    ),
  );

  useEffect(() => void subscribePresence(provider, chat.id), [provider, chat.id]);

  // Saiu da conversa: fica só o fim na memória e o histórico é pedido de novo ao voltar.
  const queryClient = useQueryClient();
  useEffect(
    () => () => {
      useProviderStore.getState().trimMessages(provider, chat.id, KEEP_WHEN_HIDDEN);
      queryClient.removeQueries({ queryKey: ["provider-messages", provider, chat.id] });
    },
    [provider, chat.id, queryClient],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [last?.id]);

  useEffect(() => {
    const target = pickReadTarget(messages, chat.unread);
    if (target) void markProviderRead(provider, chat.id, target);
  }, [provider, chat.id, messages, chat.unread]);

  useEffect(() => {
    if (!focusId) return;
    stickToBottom.current = false;
    document.getElementById(`pm-${focusId}`)?.scrollIntoView({ block: "center" });
  }, [focusId]);

  // Clique na citação: puxa o histórico até a original aparecer, rola até ela e destaca um pouco.
  const [jumpId, setJumpId] = useState<string>();
  const jumpLoaded = !!jumpId && messages.some((m) => m.id === jumpId);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = history;
  useEffect(() => {
    if (!jumpId || jumpLoaded || isFetchingNextPage || !hasNextPage) return;
    void fetchNextPage();
  }, [jumpId, jumpLoaded, hasNextPage, isFetchingNextPage, fetchNextPage]);
  useEffect(() => {
    if (!jumpId || !jumpLoaded) return;
    stickToBottom.current = false;
    document.getElementById(`pm-${jumpId}`)?.scrollIntoView({ block: "center" });
    const timer = window.setTimeout(() => setJumpId(undefined), JUMP_HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [jumpId, jumpLoaded]);
  const highlightId = jumpLoaded ? jumpId : focusId;

  // Arrastar do sistema: o evento nativo entrega o caminho; vai para a bandeja desta conversa.
  useEffect(
    () =>
      platform.onFileDrop({
        onHover: setDragging,
        onDrop: (files) =>
          files.length > 0 &&
          useComposerStore.getState().addAttachments(composerKey(provider, chat.id), files),
      }),
    [provider, chat.id],
  );

  const jump = useJumpToBottom(messages, isIncoming);
  const goToEnd = () => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    jump.onPosition(stickToBottom.current);
    if (el.scrollTop < 200 && history.hasNextPage && !history.isFetchingNextPage)
      void history.fetchNextPage();
  };

  return (
    <>
      <section className="relative flex min-w-0 flex-1 flex-col">
        {dragging ? (
          <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-3xl border-2 border-dashed border-brand-400/70 bg-ink-950/80 text-base font-medium">
            Solte para anexar
          </div>
        ) : null}
        <header className="relative z-20 flex h-16 shrink-0 items-center gap-3 border-b border-ink-800 bg-ink-900/70 px-6">
          <ProviderAvatar provider={provider} chat={chat} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold">{titleOf(chat)}</p>
            <p
              className={cn(
                "flex items-center gap-1 text-xs text-ink-400",
                status?.endsWith("…") && "text-brand-300",
              )}
            >
              {group ? <Users className="size-3" /> : null}
              {status ?? PROVIDER_NAME[provider]}
            </p>
          </div>
          <IconButton
            onClick={() => setSearchOpen((v) => !v)}
            active={searchOpen}
            title="Buscar na conversa"
          >
            <Search className="size-4" />
          </IconButton>
          <IconButton
            onClick={() => setGalleryOpen((v) => !v)}
            active={galleryOpen}
            title="Mídia, documentos e links"
          >
            <Images className="size-4" />
          </IconButton>
        </header>
        {searchOpen ? (
          <SearchBar
            messages={messages}
            onFocus={setFocusId}
            onClose={() => setSearchOpen(false)}
          />
        ) : null}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            onScroll={onScroll}
            onCopy={onCopy}
            className="min-h-0 flex-1 overflow-y-auto py-4"
          >
            {history.isFetchingNextPage ? (
              <p className="py-2 text-center text-xs text-ink-500">Buscando mensagens antigas</p>
            ) : null}
            {messages.map((m) => (
              <Bubble
                key={m.id}
                provider={provider}
                message={m}
                group={group}
                focused={highlightId === m.id}
                onReply={() => setReplyTo(m)}
                onJump={() => m.replyTo && setJumpId(m.replyTo.id)}
              />
            ))}
          </div>
          {jump.away ? <JumpToBottomButton count={jump.newCount} onClick={goToEnd} /> : null}
        </div>
        <ProviderComposer
          key={chat.id}
          provider={provider}
          chatId={chat.id}
          {...(replyTo ? { replyTo } : {})}
          onClearReply={() => setReplyTo(undefined)}
        />
      </section>
      {galleryOpen ? (
        <ProviderGallery
          provider={provider}
          messages={messages}
          onClose={() => setGalleryOpen(false)}
        />
      ) : null}
    </>
  );
};

export const ProviderChat = ({ provider }: { provider: ExternalProvider }) => {
  const activeId = useProviderStore((s) => s.activeChat[provider]);
  const chat = useProviderStore((s) => (activeId ? s.data[provider].chats[activeId] : undefined));
  return (
    <>
      <ChatList provider={provider} />
      {chat ? (
        <Conversation key={chat.id} provider={provider} chat={chat} />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-ink-500">
          Selecione uma conversa do {PROVIDER_NAME[provider]}.
        </div>
      )}
    </>
  );
};
