/**
 * Seleção de vários itens de uma lista (conversas para arquivar de uma vez). Enquanto seleciona, o
 * Esc é dela: cancela a seleção em vez de fechar a conversa.
 */
import { useCallback, useEffect, useState } from "react";
import { useEscapeLayer } from "@hooks/escapeLayers";

export interface ListSelection {
  selecting: boolean;
  selected: ReadonlySet<string>;
  start(id: string): void;
  toggle(id: string): void;
  cancel(): void;
}

const toggled = (current: ReadonlySet<string>, id: string) => {
  const next = new Set(current);
  if (!next.delete(id)) next.add(id);
  return next;
};

export const useListSelection = (): ListSelection => {
  const [selected, setSelected] = useState<ReadonlySet<string>>();
  const selecting = !!selected;
  const cancel = useCallback(() => setSelected(undefined), []);
  useEscapeLayer(selecting);

  useEffect(() => {
    if (!selecting) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && cancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, cancel]);

  return {
    selecting,
    selected: selected ?? new Set(),
    start: (id) => setSelected(new Set([id])),
    toggle: (id) => setSelected((current) => toggled(current ?? new Set(), id)),
    cancel,
  };
};
