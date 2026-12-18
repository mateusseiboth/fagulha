import {
  AppWindow,
  ChevronLeft,
  ChevronRight,
  Download,
  FileQuestion,
  FolderOpen,
  Music,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import { mediaKindOf, type MediaKind } from "@core/transfer/mediaKind";
import { formatBytes } from "@core/transfer/transferPolicy";
import { platform } from "@lib/platform";
import { useViewerStore, type ViewerItem } from "@stores/useViewerStore";
import { TextViewer } from "@features/viewer/TextViewer";
import { ZoomableImage } from "@features/viewer/ZoomableImage";
import { useEscapeLayer } from "@hooks/escapeLayers";

// pdf.js pesa: só carrega quando alguém abre um PDF.
const PdfViewer = lazy(() =>
  import("@features/viewer/PdfViewer").then((m) => ({ default: m.PdfViewer })),
);

const Unsupported = ({ item }: { item: ViewerItem }) => (
  <div className="flex flex-col items-center gap-4 text-white/80">
    <FileQuestion className="size-16 text-white/50" />
    <p className="text-sm">Este tipo de arquivo abre pelo sistema.</p>
    {item.path ? (
      <button
        onClick={() => item.path && void platform.openPath(item.path)}
        className="rounded-xl bg-white/10 px-4 py-2 text-sm hover:bg-white/20"
      >
        Abrir com o sistema
      </button>
    ) : null}
  </div>
);

const VIEWS: Record<MediaKind, (item: ViewerItem) => React.ReactNode> = {
  image: (item) => <ZoomableImage key={item.id} src={item.url} alt={item.name} />,
  video: (item) => (
    <video
      key={item.id}
      src={item.url}
      controls
      autoPlay
      className="max-h-full max-w-full rounded-xl shadow-2xl"
    />
  ),
  audio: (item) => (
    <div
      key={item.id}
      className="flex w-[min(460px,90vw)] flex-col items-center gap-5 rounded-3xl border border-white/10 bg-white/5 p-8 backdrop-blur"
    >
      <span className="flex size-24 items-center justify-center rounded-3xl bg-gradient-to-br from-brand-500 to-ember-500 text-white shadow-xl">
        <Music className="size-12" />
      </span>
      <p className="max-w-full truncate text-sm text-white/90">{item.name}</p>
      <audio src={item.url} controls autoPlay className="w-full" />
    </div>
  ),
  pdf: (item) => (
    <Suspense key={item.id}>
      <PdfViewer url={item.url} />
    </Suspense>
  ),
  text: (item) => <TextViewer key={item.id} url={item.url} name={item.name} size={item.size} />,
  other: (item) => <Unsupported item={item} />,
};

const ActionButton = ({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    title={title}
    onClick={onClick}
    className="flex size-9 items-center justify-center rounded-xl text-white/80 hover:bg-white/10 hover:text-white"
  >
    {children}
  </button>
);

/** Tudo dentro do mensageiro: imagem com zoom, vídeo, áudio, PDF e texto, com ← → entre os arquivos. */
export const MediaViewer = () => {
  const items = useViewerStore((s) => s.items);
  const index = useViewerStore((s) => s.index);
  const close = useViewerStore((s) => s.close);
  const move = useViewerStore((s) => s.move);
  const item = items[index];
  useEscapeLayer(!!item);

  useEffect(() => {
    if (!item) return;
    const KEYS: Record<string, () => void> = {
      Escape: close,
      ArrowLeft: () => move(-1),
      ArrowRight: () => move(1),
    };
    const onKey = (event: KeyboardEvent) => KEYS[event.key]?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, close, move]);

  if (!item) return null;
  const path = item.path;

  return (
    <div className="fixed inset-0 z-50 scheme-dark flex animate-fade-in flex-col bg-black/90 backdrop-blur-md">
      <header className="flex h-14 shrink-0 items-center gap-3 px-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white">{item.name}</p>
          <p className="text-xs text-white/50">
            {formatBytes(item.size)}
            {items.length > 1 ? ` · ${index + 1} de ${items.length}` : ""}
          </p>
        </div>
        {path ? (
          <>
            <ActionButton title="Abrir com…" onClick={() => void platform.openWith(path)}>
              <AppWindow className="size-4" />
            </ActionButton>
            <ActionButton
              title="Salvar como…"
              onClick={() => void platform.saveAs(path, item.name)}
            >
              <Download className="size-4" />
            </ActionButton>
            <ActionButton
              title="Abrir local do arquivo"
              onClick={() => void platform.revealPath(path)}
            >
              <FolderOpen className="size-4" />
            </ActionButton>
          </>
        ) : null}
        <ActionButton title="Fechar (Esc)" onClick={close}>
          <X className="size-5" />
        </ActionButton>
      </header>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center p-4"
        onClick={(e) => e.target === e.currentTarget && close()}
      >
        {VIEWS[mediaKindOf(item)](item)}
        {items.length > 1 ? (
          <>
            <button
              onClick={() => move(-1)}
              className="absolute top-1/2 left-4 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              title="Anterior"
            >
              <ChevronLeft className="size-6" />
            </button>
            <button
              onClick={() => move(1)}
              className="absolute top-1/2 right-4 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              title="Próximo"
            >
              <ChevronRight className="size-6" />
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
};
