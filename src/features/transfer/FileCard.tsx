import {
  AppWindow,
  Copy,
  Download,
  File as FileIcon,
  FolderOpen,
  Loader2,
  MoreVertical,
  TriangleAlert,
  X,
} from "lucide-react";
import { useState, type MouseEvent } from "react";
import type { FileContent } from "@core/chat/chatContent";
import type { TransferMethod } from "@core/transfer/streamMethods";
import { formatBytes } from "@core/transfer/transferPolicy";
import { formatEta, formatSpeed } from "@core/transfer/transferRate";
import { Button } from "@components/ui/Button";
import { ContextMenu, type MenuItem } from "@components/ui/ContextMenu";
import { cancelTransfer, confirmSlowPath } from "@features/transfer/fileActions";
import { platform } from "@lib/platform";
import { openInViewer } from "@features/viewer/viewerItems";
import { useThumbnail } from "@hooks/useThumbnail";
import {
  isImageMime,
  useTransferStore,
  type Transfer,
  type TransferStatus,
} from "@stores/useTransferStore";

const METHOD_TEXT: Record<TransferMethod, string> = {
  native: "rede local",
  direct: "direto",
  proxy: "pelo servidor",
  ibb: "caminho lento",
};

/** "42% · 12 MB/s · faltam 2 min 5 s · direto" */
const progressText = (t: Transfer) =>
  [
    `${Math.round((t.progress / Math.max(t.size, 1)) * 100)}%`,
    t.speed ? formatSpeed(t.speed) : undefined,
    t.eta === undefined ? undefined : `faltam ${formatEta(t.eta)}`,
    t.method ? METHOD_TEXT[t.method] : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

const STATUS_TEXT: Record<TransferStatus, (t: Transfer) => string> = {
  offered: () => "Recebendo",
  waiting: () => "Aguardando o contato aceitar",
  confirm: (t) => formatBytes(t.size),
  transferring: progressText,
  done: (t) => formatBytes(t.size),
  failed: (t) => t.error ?? "Falhou",
  declined: () => "Recusado",
  cancelled: () => "Cancelado",
};

const STATUS_ICON: Record<TransferStatus, React.ReactNode> = {
  offered: <Loader2 className="size-5 animate-spin" />,
  waiting: <Loader2 className="size-5 animate-spin" />,
  confirm: <TriangleAlert className="size-5 text-amber-300" />,
  transferring: <Loader2 className="size-5 animate-spin" />,
  done: <FileIcon className="size-5" />,
  failed: <TriangleAlert className="size-5 text-red-300" />,
  declined: <TriangleAlert className="size-5 text-red-300" />,
  cancelled: <TriangleAlert className="size-5 text-ink-400" />,
};

const CANCELABLE: ReadonlySet<TransferStatus> = new Set([
  "offered",
  "waiting",
  "confirm",
  "transferring",
]);

/** Arquivo grande e só o caminho lento: a pessoa decide antes de começar. */
const SlowPathPrompt = ({ t }: { t: Transfer }) =>
  t.status === "confirm" ? (
    <div className="mt-2 rounded-xl bg-well p-2.5 text-xs">
      <p>Conexão rápida indisponível. Pelo caminho lento este arquivo pode levar muito tempo.</p>
      <div className="mt-2 flex gap-2">
        <Button className="h-8 px-3 text-xs" onClick={() => confirmSlowPath(t.id, true)}>
          Enviar assim mesmo
        </Button>
        <Button variant="subtle" className="h-8 px-3 text-xs" onClick={() => cancelTransfer(t.id)}>
          Cancelar
        </Button>
      </div>
    </div>
  ) : null;

const buildMenu = (t: Transfer): MenuItem[] => {
  const path = t.path;
  if (!path) return [];
  return [
    {
      label: "Abrir",
      icon: <FileIcon className="size-4" />,
      onSelect: () => void platform.openPath(path),
    },
    {
      label: "Abrir com…",
      icon: <AppWindow className="size-4" />,
      onSelect: () => void platform.openWith(path),
    },
    {
      label: "Salvar como…",
      icon: <Download className="size-4" />,
      onSelect: () => void platform.saveAs(path, t.name),
    },
    {
      label: "Abrir local do arquivo",
      icon: <FolderOpen className="size-4" />,
      onSelect: () => void platform.revealPath(path),
    },
    {
      label: "Copiar caminho",
      icon: <Copy className="size-4" />,
      onSelect: () => void navigator.clipboard.writeText(path),
    },
  ];
};

const Progress = ({ t }: { t: Transfer }) =>
  t.status === "transferring" ? (
    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-well">
      {/* scaleX e sem transição: animar largura a cada atualização deixava a barra presa no começo. */}
      <div
        className="h-full w-full origin-left rounded-full bg-ember-400"
        style={{ transform: `scaleX(${Math.min(t.progress / Math.max(t.size, 1), 1)})` }}
      />
    </div>
  ) : null;

/** Pela miniatura; enquanto ela não chega, o espaço fica reservado. */
const FileImage = ({ t }: { t: Transfer }) => {
  const { url } = useThumbnail(t.path, t.url);
  if (!url) return <div className="mb-1.5 h-40 w-full rounded-xl bg-well" />;
  return (
    <img
      src={url}
      alt={t.name}
      className="mb-1.5 max-h-72 w-full rounded-xl object-cover"
      draggable={false}
    />
  );
};

export const FileCard = ({
  file,
  conversationId,
}: {
  file: FileContent;
  conversationId: string;
}) => {
  const transfer = useTransferStore((s) => s.transfers[file.transferId]);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const t: Transfer = transfer ?? {
    id: file.transferId,
    direction: "in",
    peer: "",
    name: file.name,
    size: file.size,
    mime: file.mime,
    status: "failed",
    progress: 0,
    error: "Arquivo de outra sessão",
  };
  const items = buildMenu(t);

  const openMenu = (event: MouseEvent) => {
    if (items.length === 0) return;
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY });
  };

  return (
    <div
      onContextMenu={openMenu}
      onClick={(e) =>
        (e.target as HTMLElement).closest("button") === null && openInViewer(conversationId, t.id)
      }
      className="group/file relative w-72"
    >
      {t.url && isImageMime(t.mime) ? <FileImage t={t} /> : null}
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-well">
          {STATUS_ICON[t.status]}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{t.name}</p>
          <p className="truncate text-xs opacity-75">{STATUS_TEXT[t.status](t)}</p>
          <Progress t={t} />
        </div>
        {CANCELABLE.has(t.status) ? (
          <button
            onClick={() => cancelTransfer(t.id)}
            title="Cancelar"
            aria-label="Cancelar transferência"
            className="flex size-8 items-center justify-center rounded-lg opacity-70 hover:bg-well hover:opacity-100"
          >
            <X className="size-4" />
          </button>
        ) : null}
        {items.length > 0 && !CANCELABLE.has(t.status) ? (
          <button
            onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}
            title="Opções"
            className="flex size-8 items-center justify-center rounded-lg opacity-70 hover:bg-well hover:opacity-100"
          >
            <MoreVertical className="size-4" />
          </button>
        ) : null}
      </div>
      <SlowPathPrompt t={t} />
      {menu ? (
        <ContextMenu items={items} position={menu} onClose={() => setMenu(undefined)} />
      ) : null}
    </div>
  );
};
