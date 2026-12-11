/** Ctrl+F abre a busca da conversa (em vez da busca do webview, que não acha mensagem fora da tela). */
import { useEffect } from "react";
import { useUiStore } from "@stores/useUiStore";

export const useSearchShortcut = () => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      useUiStore.getState().setSearchOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
};
