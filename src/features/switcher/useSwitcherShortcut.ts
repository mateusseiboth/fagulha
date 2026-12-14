/** Ctrl+J abre (ou fecha) a caixa de ir direto para uma conversa, em qualquer tela do app. */
import { useEffect } from "react";
import { useUiStore } from "@stores/useUiStore";

export const useSwitcherShortcut = () => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "j") return;
      event.preventDefault();
      const ui = useUiStore.getState();
      ui.setSwitcherOpen(!ui.switcherOpen);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
};
