/**
 * Esc com a conversa aberta volta para a tela vazia, como no WhatsApp Web. Só vale o Esc que
 * sobrou: menu, diálogo, visualizador, seleção, edição ou busca abertos usam o Esc antes.
 *
 * As camadas são lidas na CAPTURA (antes de qualquer outro tratar a tecla): quem fecha com Esc
 * some no mesmo evento, e olhando depois a conversa fecharia junto com o menu. Campo que trata o
 * Esc no `onKeyDown` (edição, busca, menu "/") chama `preventDefault`.
 */
import { useEffect } from "react";
import { hasEscapeLayer } from "@hooks/escapeLayers";

export const useEscapeToClose = (onEscape: () => void) => {
  useEffect(() => {
    let taken = false;
    const onCapture = (event: KeyboardEvent) => {
      taken = event.key === "Escape" && hasEscapeLayer();
    };
    const onBubble = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || taken || event.defaultPrevented || event.isComposing) return;
      onEscape();
    };
    window.addEventListener("keydown", onCapture, true);
    window.addEventListener("keydown", onBubble);
    return () => {
      window.removeEventListener("keydown", onCapture, true);
      window.removeEventListener("keydown", onBubble);
    };
  }, [onEscape]);
};
