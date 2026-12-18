/**
 * Mensagens deste computador, no IndexedDB do webview (um banco por conta). É daqui que a conversa
 * abre; o servidor só completa o que falta (`@features/history/localHistory`).
 *
 * - `messages`: uma linha por mensagem (`@core/chat/storedMessages`), com o índice
 *   `conversation` (conversa + horário) para ler de trás para frente.
 * - `meta`: marcas de uma vez só (o índice da busca já copiado para cá).
 */
import { mergeStored, type StoredMessage } from "@core/chat/storedMessages";

export interface MessageDb {
  /** Devolve quantas linhas eram novas. */
  put(entries: StoredMessage[]): Promise<number>;
  /** Só as que ainda não estão: a cópia do índice da busca não troca a mensagem completa. */
  putMissing(entries: StoredMessage[]): Promise<number>;
  /**
   * As `limit` mais novas da conversa com horário até `before` (inclusive), pulando as que a tela
   * já tem: duas mensagens no mesmo milissegundo não se perdem na virada de página.
   */
  readBefore(
    conversationId: string,
    before: number,
    limit: number,
    isKnown: (id: string) => boolean,
  ): Promise<StoredMessage[]>;
  flag(name: string): Promise<boolean>;
  setFlag(name: string): Promise<void>;
  close(): void;
}

const VERSION = 1;
const MESSAGES = "messages";
const META = "meta";
const CONVERSATION_INDEX = "conversation";

const requestOf = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

const upgrade = (db: IDBDatabase) => {
  const messages = db.createObjectStore(MESSAGES, { keyPath: "key" });
  messages.createIndex(CONVERSATION_INDEX, ["conversationId", "timestamp"]);
  db.createObjectStore(META);
};

const openDatabase = (account: string) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(`fagulha-messages:${account}`, VERSION);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

type Merge = (existing: StoredMessage | undefined, incoming: StoredMessage) => StoredMessage;

const keepExisting: Merge = (existing, incoming) => existing ?? incoming;

/** Cada entrada se junta à que já existe na mesma transação (ao vivo e depois pelo MAM). */
const putAll = async (db: IDBDatabase, entries: StoredMessage[], merge: Merge) => {
  const tx = db.transaction(MESSAGES, "readwrite");
  const store = tx.objectStore(MESSAGES);
  let added = 0;
  for (const entry of entries) {
    const current = store.get(entry.key);
    current.onsuccess = () => {
      const existing = current.result as StoredMessage | undefined;
      added += existing ? 0 : 1;
      store.put(merge(existing, entry));
    };
  }
  await finished(tx);
  return added;
};

const readBefore = (
  db: IDBDatabase,
  conversationId: string,
  before: number,
  limit: number,
  isKnown: (id: string) => boolean,
) =>
  new Promise<StoredMessage[]>((resolve, reject) => {
    const index = db.transaction(MESSAGES).objectStore(MESSAGES).index(CONVERSATION_INDEX);
    const range = IDBKeyRange.bound([conversationId, -Infinity], [conversationId, before]);
    const found: StoredMessage[] = [];
    const cursor = index.openCursor(range, "prev");
    cursor.onerror = () => reject(cursor.error);
    cursor.onsuccess = () => {
      const current = cursor.result;
      if (!current || found.length >= limit) return resolve(found.toReversed());
      const entry = current.value as StoredMessage;
      if (!isKnown(entry.message.id)) found.push(entry);
      current.continue();
    };
  });

export const openMessageDb = async (account: string): Promise<MessageDb> => {
  const db = await openDatabase(account);
  return {
    put: (entries) =>
      entries.length === 0 ? Promise.resolve(0) : putAll(db, entries, mergeStored),
    putMissing: (entries) =>
      entries.length === 0 ? Promise.resolve(0) : putAll(db, entries, keepExisting),
    readBefore: (conversationId, before, limit, isKnown) =>
      readBefore(db, conversationId, before, limit, isKnown),
    flag: async (name) =>
      (await requestOf(db.transaction(META).objectStore(META).get(name))) === true,
    setFlag: async (name) => {
      const tx = db.transaction(META, "readwrite");
      tx.objectStore(META).put(true, name);
      await finished(tx);
    },
    close: () => db.close(),
  };
};
