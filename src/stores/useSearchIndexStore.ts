/** Andamento do índice da busca em todas as conversas, para a tela mostrar. */
import { create } from "zustand";

interface SearchIndexStore {
  /** Lendo o histórico do servidor para o índice. */
  crawling: boolean;
  /** Mensagens no índice deste computador. */
  total?: number;
  setCrawling(crawling: boolean): void;
  setTotal(total: number): void;
}

export const useSearchIndexStore = create<SearchIndexStore>()((set) => ({
  crawling: false,
  setCrawling: (crawling) => set({ crawling }),
  setTotal: (total) => set({ total }),
}));
