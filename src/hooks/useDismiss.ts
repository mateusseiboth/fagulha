/**
 * Fecha menu ou painel ao clicar fora dele ou apertar Esc. `ref` é o que conta como "dentro"
 * (o botão que abre e o próprio painel). `onClose` precisa ser estável (setState ou useCallback).
 */
import { useEffect, type RefObject } from "react";
import { addEscapeLayer } from "@hooks/escapeLayers";

export const useDismiss = (
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  active = true,
) => {
  useEffect(() => {
    if (!active) return;
    const onDown = (event: MouseEvent) => !ref.current?.contains(event.target as Node) && onClose();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    const removeLayer = addEscapeLayer();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      removeLayer();
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [ref, onClose, active]);
};
