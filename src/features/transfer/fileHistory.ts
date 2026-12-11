/**
 * Arquivos trocados ficam registrados neste computador: o servidor não guarda arquivo (SI/IBB é
 * direto entre os aparelhos), então sem isso a conversa e a galeria perdem tudo ao fechar o app.
 */
import { createStore, entries, set } from "idb-keyval";

export interface FileRecord {
  id: string;
  conversationId: string;
  direction: "in" | "out";
  from: string;
  name: string;
  size: number;
  mime: string;
  path: string;
  timestamp: number;
}

const store = createStore("fagulha-files", "records");

export const saveFileRecord = (record: FileRecord) => set(record.id, record, store);

export const listFileRecords = async (conversationId: string) =>
  (await entries<string, FileRecord>(store))
    .map(([, r]) => r)
    .filter((r) => r.conversationId === conversationId)
    .toSorted((a, b) => a.timestamp - b.timestamp);
