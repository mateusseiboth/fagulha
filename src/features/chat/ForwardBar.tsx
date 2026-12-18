import { Forward, X } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@components/ui/Button";
import { useEscapeLayer } from "@hooks/escapeLayers";
import { useForwardStore } from "@stores/useForwardStore";

/** No lugar do campo de mensagem enquanto escolhe o que encaminhar. */
export const ForwardBar = () => {
  const count = useForwardStore((s) => s.selected.length);
  const cancel = useForwardStore((s) => s.cancel);
  const openPicker = useForwardStore((s) => s.openPicker);
  const label = count === 1 ? "1 selecionada" : `${count} selecionadas`;

  useEscapeLayer();
  // Esc cancela a seleção; com a janela de destinos aberta, o Esc é dela.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) =>
      event.key === "Escape" && !useForwardStore.getState().pickerOpen && cancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancel]);

  return (
    <div className="flex shrink-0 items-center gap-3 border-t border-ink-800 px-6 py-4">
      <button
        onClick={cancel}
        title="Cancelar"
        className="flex size-9 items-center justify-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-ink-100"
      >
        <X className="size-5" />
      </button>
      <span className="flex-1 text-sm text-ink-300">{label}</span>
      <Button onClick={openPicker} disabled={count === 0}>
        <Forward className="size-4" />
        Encaminhar
      </Button>
    </div>
  );
};
