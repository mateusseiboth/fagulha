/**
 * Menus e painéis abertos que fecham com Esc. Enquanto houver um, o Esc é dele: a conversa só
 * fecha com um Esc que não tinha mais nada para fechar.
 */
import { useEffect } from "react";

const layers = new Set<symbol>();

/** Registra uma camada aberta. Devolve o "remover". */
export const addEscapeLayer = () => {
  const layer = Symbol("escape-layer");
  layers.add(layer);
  return () => void layers.delete(layer);
};

const hasModalOpen = () => !!document.querySelector("dialog[open]");

export const hasEscapeLayer = () => layers.size > 0 || hasModalOpen();

/** Camada aberta enquanto `active`, para quem trata o próprio Esc sem o `useDismiss`. */
export const useEscapeLayer = (active = true) =>
  useEffect(() => (active ? addEscapeLayer() : undefined), [active]);
