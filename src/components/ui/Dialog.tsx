import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { IconButton } from "@components/ui/Button";

/** Diálogo modal com o `<dialog>` nativo: foco preso, Esc fecha, sem biblioteca. */
export const Dialog = ({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(640px,92vw)] rounded-2xl border border-ink-700 bg-ink-850 p-0 text-ink-100 shadow-2xl shadow-black/50 backdrop:bg-black/60 backdrop:backdrop-blur-sm open:animate-pop-in"
    >
      <header className="flex items-center justify-between border-b border-ink-750 px-5 py-4">
        <h2 className="text-base font-semibold">{title}</h2>
        <IconButton onClick={onClose} aria-label="Fechar">
          <X className="size-4" />
        </IconButton>
      </header>
      <div className="p-5">{children}</div>
    </dialog>
  );
};
