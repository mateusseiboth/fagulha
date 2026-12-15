/** Ctrl+Shift+F abre (ou fecha) a busca em todas as conversas, em qualquer tela do app. */
import { useEffect } from "react";
import { useUiStore } from "@stores/useUiStore";

export const useGlobalSearchShortcut = () => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
      if (event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      const ui = useUiStore.getState();
      ui.setGlobalSearchOpen(!ui.globalSearchOpen);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
};
