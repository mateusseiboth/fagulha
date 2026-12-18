import { FileText, Film, Link2, Music, X } from "lucide-react";
import { useMemo, useState } from "react";
import { collectLinks } from "@core/chat/links";
import { formatListTime } from "@core/chat/preview";
import { mediaKindOf, type MediaKind } from "@core/transfer/mediaKind";
import { formatBytes } from "@core/transfer/transferPolicy";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { IconButton } from "@components/ui/Button";
import { cn } from "@lib/cn";
import { platform } from "@lib/platform";
import { useThumbnail } from "@hooks/useThumbnail";
import { useChatStore } from "@stores/useChatStore";
import { useTransferStore } from "@stores/useTransferStore";
import { useUiStore } from "@stores/useUiStore";
import { useViewerStore, type ViewerItem } from "@stores/useViewerStore";
import { conversationFiles } from "@features/viewer/viewerItems";

type Tab = "media" | "docs" | "links";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "media", label: "Mídia" },
  { id: "docs", label: "Documentos" },
  { id: "links", label: "Links" },
];

const NO_MESSAGES: ChatMessage[] = [];
const VISUAL_KINDS = new Set<MediaKind>(["image", "video"]);

const DOC_ICON: Record<MediaKind, React.ReactNode> = {
  image: <FileText className="size-5" />,
  video: <Film className="size-5" />,
  audio: <Music className="size-5" />,
  pdf: <FileText className="size-5 text-red-300" />,
  text: <FileText className="size-5 text-sky-300" />,
  other: <FileText className="size-5" />,
};

const Empty = ({ text }: { text: string }) => (
  <p className="px-6 pt-16 text-center text-sm text-ink-500">{text}</p>
);

const GridImage = ({ item }: { item: ViewerItem }) => {
  const { url } = useThumbnail(item.path, item.url);
  if (!url) return null;
  return (
    <img
      src={url}
      alt={item.name}
      loading="lazy"
      className="size-full object-cover transition-transform group-hover:scale-105"
    />
  );
};

const MediaGrid = ({ items }: { items: ViewerItem[] }) => {
  const open = useViewerStore((s) => s.open);
  if (items.length === 0) return <Empty text="Nenhuma imagem ou vídeo nesta conversa." />;
  return (
    <div className="grid grid-cols-3 gap-1.5 p-3">
      {items.map((item, index) => (
        <button
          key={item.id}
          onClick={() => open(items, index)}
          className="group relative aspect-square overflow-hidden rounded-lg bg-ink-800"
        >
          {mediaKindOf(item) === "image" ? (
            <GridImage item={item} />
          ) : (
            <span className="flex size-full items-center justify-center text-ink-400">
              <Film className="size-7" />
            </span>
          )}
        </button>
      ))}
    </div>
  );
};

const DocList = ({ items }: { items: ViewerItem[] }) => {
  const open = useViewerStore((s) => s.open);
  if (items.length === 0) return <Empty text="Nenhum documento nesta conversa." />;
  return (
    <div className="flex flex-col gap-0.5 p-2">
      {items.map((item, index) => (
        <button
          key={item.id}
          onClick={() => open(items, index)}
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-ink-800"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ink-800 text-ink-300">
            {DOC_ICON[mediaKindOf(item)]}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm">{item.name}</span>
            <span className="block text-xs text-ink-500">{formatBytes(item.size)}</span>
          </span>
        </button>
      ))}
    </div>
  );
};

const LinkList = ({ messages }: { messages: readonly ChatMessage[] }) => {
  const links = useMemo(() => collectLinks(messages), [messages]);
  if (links.length === 0) return <Empty text="Nenhum link nas mensagens carregadas." />;
  return (
    <div className="flex flex-col gap-0.5 p-2">
      {links.map((link) => (
        <button
          key={link.url}
          onClick={() => void platform.openUrl(link.url)}
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-ink-800"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ink-800 text-sky-300">
            <Link2 className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm text-sky-200">
              {link.url.replace(/^https?:\/\//, "")}
            </span>
            <span className="block text-xs text-ink-500">{formatListTime(link.timestamp)}</span>
          </span>
        </button>
      ))}
    </div>
  );
};

/** Painel do WhatsApp: mídia, documentos e links trocados na conversa, tudo aberto dentro do app. */
export const GalleryPanel = ({ conversationId }: { conversationId: string }) => {
  const [tab, setTab] = useState<Tab>("media");
  const close = useUiStore((s) => s.toggleGallery);
  const messages = useChatStore((s) => s.messages[conversationId] ?? NO_MESSAGES);
  const transfers = useTransferStore((s) => s.transfers);
  // `messages` e `transfers` só existem para refazer a lista quando chega arquivo novo.
  const files = useMemo(
    () => (messages && transfers ? conversationFiles(conversationId) : []),
    [conversationId, messages, transfers],
  );
  const media = files.filter((f) => VISUAL_KINDS.has(mediaKindOf(f)));
  const docs = files.filter((f) => !VISUAL_KINDS.has(mediaKindOf(f)));

  const CONTENT: Record<Tab, () => React.ReactNode> = {
    media: () => <MediaGrid items={media.toReversed()} />,
    docs: () => <DocList items={docs.toReversed()} />,
    links: () => <LinkList messages={messages} />,
  };

  return (
    <aside className="flex w-[340px] shrink-0 animate-fade-in flex-col border-l border-ink-800 bg-ink-900">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-ink-800 px-4">
        <p className="text-sm font-semibold">Mídia, documentos e links</p>
        <IconButton onClick={close} aria-label="Fechar">
          <X className="size-4" />
        </IconButton>
      </header>
      <div className="m-3 flex gap-1 rounded-xl bg-ink-850 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "flex-1 rounded-lg py-1.5 text-xs font-medium text-ink-400 hover:text-ink-200",
              tab === t.id && "bg-ink-750 text-ink-100 shadow",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{CONTENT[tab]()}</div>
    </aside>
  );
};
