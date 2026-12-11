import { FileText, X } from "lucide-react";
import { formatBytes } from "@core/transfer/transferPolicy";
import { useAttachments, useComposerStore } from "@stores/useComposerStore";

/** Anexos esperando o Enter. Serve ao chat da empresa e ao WhatsApp/Telegram (chave própria por conversa). */
export const AttachmentTray = ({ conversationId }: { conversationId: string }) => {
  const files = useAttachments(conversationId);
  const remove = useComposerStore((s) => s.removeAttachment);
  if (files.length === 0) return null;

  return (
    <div className="mb-2 flex animate-fade-in gap-2 overflow-x-auto rounded-2xl border border-ink-750 bg-ink-850 p-2">
      {files.map((a) => (
        <div
          key={a.id}
          className="group relative flex w-28 shrink-0 flex-col items-center gap-1 rounded-xl bg-ink-800 p-2"
        >
          {a.previewUrl ? (
            <img
              src={a.previewUrl}
              alt={a.file.name}
              className="h-16 w-full rounded-lg object-cover"
            />
          ) : (
            <span className="flex h-16 w-full items-center justify-center rounded-lg bg-ink-750 text-ink-400">
              <FileText className="size-7" />
            </span>
          )}
          <p className="w-full truncate text-center text-[11px] text-ink-300">
            {a.file.name || "imagem colada"}
          </p>
          <p className="text-[10px] text-ink-500">{formatBytes(a.file.size)}</p>
          <button
            onClick={() => remove(conversationId, a.id)}
            title="Tirar"
            className="absolute -top-1.5 -right-1.5 hidden size-5 items-center justify-center rounded-full bg-ink-900 text-ink-300 shadow group-hover:flex hover:text-red-300"
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
};
