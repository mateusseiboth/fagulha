/** Transferências de arquivo em andamento e concluídas nesta sessão (não vão para o histórico do servidor). */
import { create } from "zustand";
import type { TransferMethod } from "@core/transfer/streamMethods";

export type TransferStatus =
  | "offered"
  | "waiting"
  | "confirm"
  | "transferring"
  | "done"
  | "failed"
  | "declined"
  | "cancelled";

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
  /** Por onde está indo: rede local (Fagulha), direto, pelo servidor ou caminho lento. */
  method?: TransferMethod;
  /** Bytes por segundo, média dos últimos segundos. */
  speed?: number;
  /** Segundos que faltam, pela velocidade atual. */
  eta?: number;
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
