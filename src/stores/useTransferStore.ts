/** Transferências de arquivo em andamento e concluídas nesta sessão (não vão para o histórico do servidor). */
import { create } from "zustand";

export type TransferStatus =
  | "offered"
  | "waiting"
  | "transferring"
  | "done"
  | "failed"
  | "declined";

export interface Transfer {
  id: string;
  direction: "in" | "out";
  peer: string;
  name: string;
  size: number;
  mime: string;
  status: TransferStatus;
  progress: number;
  /** Prévia de imagem (blob em memória). */
  url?: string;
  /** Onde ficou gravado (recebido). */
  path?: string;
  error?: string;
}

interface TransferStore {
  transfers: Record<string, Transfer>;
  add(transfer: Transfer): void;
  update(id: string, patch: Partial<Transfer>): void;
}

export const useTransferStore = create<TransferStore>()((set) => ({
  transfers: {},
  add: (transfer) => set((s) => ({ transfers: { ...s.transfers, [transfer.id]: transfer } })),
  update: (id, patch) =>
    set((s) => {
      const current = s.transfers[id];
      if (!current) return s;
      return { transfers: { ...s.transfers, [id]: { ...current, ...patch } } };
    }),
}));

export const isImageMime = (mime: string) => mime.startsWith("image/");

export const toBlobUrl = (bytes: Uint8Array<ArrayBuffer>, mime: string) =>
  URL.createObjectURL(new Blob([bytes], { type: mime }));
