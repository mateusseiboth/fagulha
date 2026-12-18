import {
  AppWindow,
  Download,
  File as FileIcon,
  FolderOpen,
  Loader2,
  MoreVertical,
  Play,
} from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import type { ExternalProvider, MediaKind, SidecarMessage } from "@core/sidecar/sidecarTypes";
import { formatBytes } from "@core/transfer/transferPolicy";
import { ContextMenu, type MenuItem } from "@components/ui/ContextMenu";
import { cn } from "@lib/cn";
import { platform } from "@lib/platform";
import { useThumbnail } from "@hooks/useThumbnail";
import { RichText } from "@features/chat/RichText";
import { autoDownload, downloadMedia } from "@features/providers/providerService";
import { openProviderMedia } from "@features/providers/providerViewer";

type MediaProps = { provider: ExternalProvider; message: SidecarMessage };

const formatDuration = (seconds = 0) =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

/** Clique que baixa e abre, com o "carregando" enquanto o arquivo vem. */
const useOpen = ({ provider, message }: MediaProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const open = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await openProviderMedia(provider, message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, open };
};

/** Prévia: o arquivo baixado, senão a miniatura que veio na mensagem. */
const previewSrc = (message: SidecarMessage) => {
  const media = message.media;
  if (media?.path) return platform.fileUrl(media.path);
  return media?.thumbnail ? `data:image/jpeg;base64,${media.thumbnail}` : undefined;
};

/**
 * Miniatura por baixo e o arquivo por cima, aparecendo só quando terminou de carregar: trocar uma
 * pela outra direto fazia a imagem piscar.
 */
const SmoothImage = ({ message, sticker }: { message: SidecarMessage; sticker: boolean }) => {
  const [loaded, setLoaded] = useState(false);
  const media = message.media;
  const thumb = media?.thumbnail ? `data:image/jpeg;base64,${media.thumbnail}` : undefined;
  const { url: full } = useThumbnail(
    media?.path,
    media?.path ? platform.fileUrl(media.path) : undefined,
  );
  return (
    <span className="relative block">
      {thumb && !(full && loaded) ? (
        <img
          src={thumb}
          alt=""
          className={cn("w-full object-cover", !sticker && "blur-[1px]")}
          draggable={false}
        />
      ) : null}
      {full ? (
        <img
          src={full}
          alt=""
          onLoad={() => setLoaded(true)}
          className={cn(
            "w-full object-cover transition-opacity duration-200",
            thumb && !loaded ? "absolute inset-0 opacity-0" : "opacity-100",
          )}
          draggable={false}
        />
      ) : null}
    </span>
  );
};

/** Figurinha sem arquivo nem miniatura: aviso pequeno no lugar de um bloco vazio. */
const StickerUnavailable = ({
  busy,
  error,
  onRetry,
}: {
  busy: boolean;
  error?: string;
  onRetry: () => void;
}) => (
  <button
    onClick={onRetry}
    className="flex items-center gap-2 rounded-xl bg-ink-800 px-3 py-2 text-xs text-ink-400 hover:text-ink-200"
  >
    {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
    {error ? "Figurinha indisponível" : "Figurinha"}
  </button>
);

const VisualMedia = ({ provider, message, video }: MediaProps & { video?: boolean }) => {
  const { busy, error, open } = useOpen({ provider, message });
  useEffect(() => autoDownload(provider, message), [provider, message]);
  const src = previewSrc(message);
  const media = message.media;
  const sticker = media?.kind === "sticker";

  if (sticker && !src)
    return (
      <StickerUnavailable busy={busy} {...(error ? { error } : {})} onRetry={() => void open()} />
    );
  // Figurinha animada do Telegram vem em vídeo (WebM): toca em loop, sem som, como no app.
  if (sticker && media?.path && media.mime.startsWith("video/"))
    return <video src={src} autoPlay loop muted playsInline className="max-h-40 max-w-40" />;

  return (
    <button
      onClick={() => void open()}
      className={cn(
        "relative block overflow-hidden",
        sticker ? "max-w-40" : "w-64 rounded-xl bg-well",
      )}
    >
      {src && !(video && media?.path) ? (
        <SmoothImage message={message} sticker={sticker} />
      ) : (
        <span className="flex h-24 items-center justify-center text-xs opacity-70">
          {video ? "Vídeo" : "Imagem"}
        </span>
      )}
      {video || busy ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-black/55 text-white">
            {busy ? <Loader2 className="size-6 animate-spin" /> : <Play className="size-6" />}
          </span>
        </span>
      ) : null}
      {error ? (
        <span className="absolute inset-x-0 bottom-0 scheme-dark bg-black/70 px-2 py-1 text-[11px] text-red-200">
          {error}
        </span>
      ) : null}
    </button>
  );
};

/** Áudio e mensagem de voz tocam na própria conversa: baixa no primeiro play. */
const AudioMedia = ({ provider, message }: MediaProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const path = message.media?.path;

  const load = async () => {
    setBusy(true);
    setError(undefined);
    await downloadMedia(provider, message).catch((e: Error) => setError(e.message));
    setBusy(false);
  };

  if (path)
    return (
      <audio
        src={platform.fileUrl(path)}
        controls
        autoPlay={false}
        className="h-10 w-72 max-w-full"
      />
    );
  return (
    <button
      onClick={() => void load()}
      className="flex w-64 items-center gap-3 rounded-xl bg-well px-3 py-2"
    >
      <span className="flex size-9 items-center justify-center rounded-full bg-current/20">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
      </span>
      <span className="flex-1 text-left text-sm">
        {message.media?.kind === "voice" ? "Mensagem de voz" : "Áudio"}
      </span>
      <span className="text-xs opacity-75">{formatDuration(message.media?.durationSeconds)}</span>
      {error ? <span className="text-[11px] text-red-200">{error}</span> : null}
    </button>
  );
};

const fileMenu = (path: string, name: string): MenuItem[] => [
  {
    label: "Abrir com…",
    icon: <AppWindow className="size-4" />,
    onSelect: () => void platform.openWith(path),
  },
  {
    label: "Salvar como…",
    icon: <Download className="size-4" />,
    onSelect: () => void platform.saveAs(path, name),
  },
  {
    label: "Abrir local do arquivo",
    icon: <FolderOpen className="size-4" />,
    onSelect: () => void platform.revealPath(path),
  },
];

const DocumentMedia = ({ provider, message }: MediaProps) => {
  const { busy, error, open } = useOpen({ provider, message });
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const media = message.media;
  const name = media?.fileName ?? "Documento";
  const path = media?.path;
  const openMenu = (event: MouseEvent) => {
    if (!path) return;
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY });
  };
  return (
    <div onContextMenu={openMenu} className="flex w-72 items-center gap-3">
      <button
        onClick={() => void open()}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-well">
          {busy ? <Loader2 className="size-5 animate-spin" /> : <FileIcon className="size-5" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block text-xs opacity-75">
            {error ??
              (media?.size ? formatBytes(media.size) : path ? "Baixado" : "Clique para baixar")}
          </span>
        </span>
      </button>
      {path ? (
        <button
          onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}
          title="Opções"
          className="flex size-8 items-center justify-center rounded-lg opacity-70 hover:bg-well hover:opacity-100"
        >
          <MoreVertical className="size-4" />
        </button>
      ) : null}
      {menu && path ? (
        <ContextMenu
          items={fileMenu(path, name)}
          position={menu}
          onClose={() => setMenu(undefined)}
        />
      ) : null}
    </div>
  );
};

const MEDIA_VIEWS: Record<MediaKind, (props: MediaProps) => React.ReactNode> = {
  image: (p) => <VisualMedia {...p} />,
  sticker: (p) => <VisualMedia {...p} />,
  video: (p) => <VisualMedia {...p} video />,
  audio: (p) => <AudioMedia {...p} />,
  voice: (p) => <AudioMedia {...p} />,
  document: (p) => <DocumentMedia {...p} />,
};

export const ProviderMedia = (props: MediaProps) => {
  const media = props.message.media;
  if (!media) return null;
  return (
    <div className="flex flex-col gap-1.5">
      {MEDIA_VIEWS[media.kind](props)}
      {media.caption ? <RichText text={media.caption} /> : null}
    </div>
  );
};
