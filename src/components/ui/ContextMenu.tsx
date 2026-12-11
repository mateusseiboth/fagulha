import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@lib/cn";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}

/** Menu flutuante na posição do clique (botão direito) ou ancorado num botão (três pontos). */
export const ContextMenu = ({
  items,
  position,
  onClose,
}: {
  items: MenuItem[];
  position: { x: number; y: number };
  onClose: () => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: Event) => !ref.current?.contains(event.target as Node) && onClose();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  // Não deixa o menu sair da janela.
  const left = Math.min(position.x, window.innerWidth - 230);
  const top = Math.min(position.y, window.innerHeight - items.length * 38 - 16);

  // Portal no body: a lista virtualizada usa `transform` nas linhas, e dentro de um elemento com
  // transform o `fixed` vira relativo a ele (o menu abria fora da tela, cortado).
  return createPortal(
    <div
      ref={ref}
      className="fixed z-50 w-56 animate-pop-in rounded-xl border border-ink-700 bg-ink-850 p-1 shadow-2xl shadow-black/60"
      style={{ left, top }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-ink-200 hover:bg-ink-750 disabled:opacity-40 disabled:hover:bg-transparent",
            item.danger && "text-red-300",
          )}
        >
          <span className="flex size-4 items-center justify-center text-ink-400">{item.icon}</span>
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  );
};
