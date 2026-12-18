import { Archive, ArchiveRestore, Check, X } from "lucide-react";
import { cn } from "@lib/cn";

/** Marca de seleção da conversa, no lugar do clique que abriria. */
export const SelectionMark = ({ checked }: { checked: boolean }) => (
  <span
    className={cn(
      "flex size-5 shrink-0 items-center justify-center rounded-full border",
      checked ? "border-brand-500 bg-brand-500 text-white" : "border-ink-600",
    )}
  >
    {checked ? <Check className="size-3" /> : null}
  </span>
);

const ARCHIVE_ACTIONS = {
  archive: { label: "Arquivar", icon: <Archive className="size-4" /> },
  unarchive: { label: "Desarquivar", icon: <ArchiveRestore className="size-4" /> },
} as const;

/** Em cima da lista enquanto seleciona conversas: quantas e arquivar (ou desarquivar) todas. */
export const ConversationSelectionBar = ({
  count,
  action,
  onAction,
  onCancel,
}: {
  count: number;
  action: keyof typeof ARCHIVE_ACTIONS;
  onAction: () => void;
  onCancel: () => void;
}) => (
  <div className="mb-1 flex items-center gap-2 rounded-2xl bg-ink-800 px-2 py-1.5">
    <button
      onClick={onCancel}
      title="Cancelar"
      className="flex size-8 items-center justify-center rounded-full text-ink-400 hover:bg-ink-750 hover:text-ink-100"
    >
      <X className="size-4" />
    </button>
    <span className="flex-1 text-sm text-ink-300">
      {count === 1 ? "1 selecionada" : `${count} selecionadas`}
    </span>
    <button
      onClick={onAction}
      disabled={count === 0}
      className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-brand-300 hover:bg-ink-750 disabled:opacity-40"
    >
      {ARCHIVE_ACTIONS[action].icon}
      {ARCHIVE_ACTIONS[action].label}
    </button>
  </div>
);
