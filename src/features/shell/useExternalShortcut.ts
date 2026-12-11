/** Ctrl+B mostra ou esconde os botões de WhatsApp e Telegram na barra lateral. */
import { useEffect } from "react";
import { useUiStore } from "@stores/useUiStore";

export const useExternalShortcut = () => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "b") return;
      event.preventDefault();
      useUiStore.getState().toggleExternal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
};
