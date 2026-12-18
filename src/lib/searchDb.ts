/**
 * Índice da busca em todas as conversas, no IndexedDB do webview (um banco por conta). O
 * localStorage não serve: são todas as mensagens do histórico, e ele tem 5 MB.
 *
 * - `messages`: uma linha por mensagem, com o índice `words` (multiEntry) para achar pelo começo
 *   de qualquer palavra.
 * - `crawl`: até onde o histórico de cada arquivo (o meu e o de cada sala) já foi lido.
 */
import {
  matchesPlan,
  mergeIndexed,
  type IndexedMessage,
  type SearchPlan,
} from "@core/search/messageIndex";

export interface CrawlState {
  /** `me` (meu arquivo: todas as conversas diretas) ou o JID da sala. */
  target: string;
  /** Página do servidor (RSM) de onde continuar para trás. */
  before?: string;
  complete: boolean;
  /** A mensagem mais nova já lida: na volta, a leitura do mais novo para trás para nela. */
  headAt?: number;
}

export interface SearchDb {
  put(entries: IndexedMessage[]): Promise<void>;
  /** Quais destas chaves já estão no índice. */
  known(keys: string[]): Promise<Set<string>>;
  search(plan: SearchPlan, limit: number): Promise<IndexedMessage[]>;
  count(): Promise<number>;
  /** Até `limit` linhas depois da chave `after`, em ordem de chave: para ler o índice aos poucos. */
  readPage(after: string | undefined, limit: number): Promise<IndexedMessage[]>;
  crawlState(target: string): Promise<CrawlState | undefined>;
  saveCrawlState(state: CrawlState): Promise<void>;
  close(): void;
}

const VERSION = 1;
const MESSAGES = "messages";
const CRAWL = "crawl";
const WORDS_INDEX = "words";
/** Teto de candidatas por busca: palavra muito comum não trava a tela. */
const MAX_CANDIDATES = 20_000;
/** Maior caractere do BMP: fecha a faixa "começa com". */
const PREFIX_END = "￿";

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
  messages.createIndex(WORDS_INDEX, "words", { multiEntry: true });
  db.createObjectStore(CRAWL, { keyPath: "target" });
};

const openDatabase = (account: string) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(`fagulha-search:${account}`, VERSION);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Cada entrada se junta à que já existe (edição antes da original, por exemplo) na mesma transação. */
const putAll = (db: IDBDatabase, entries: IndexedMessage[]) => {
  const tx = db.transaction(MESSAGES, "readwrite");
  const store = tx.objectStore(MESSAGES);
  for (const entry of entries) {
    const current = store.get(entry.key);
    current.onsuccess = () =>
      store.put(mergeIndexed(current.result as IndexedMessage | undefined, entry));
  }
  return finished(tx);
};

const knownOf = async (db: IDBDatabase, keys: string[]) => {
  const store = db.transaction(MESSAGES).objectStore(MESSAGES);
  const found = await Promise.all(keys.map((key) => requestOf(store.getKey(key))));
  return new Set(keys.filter((_, i) => found[i] !== undefined));
};

/** Varre as mensagens com alguma palavra que começa pela sonda e fica com as que têm o termo inteiro. */
const searchIn = (db: IDBDatabase, plan: SearchPlan, limit: number) =>
  new Promise<IndexedMessage[]>((resolve, reject) => {
    const index = db.transaction(MESSAGES).objectStore(MESSAGES).index(WORDS_INDEX);
    const range = IDBKeyRange.bound(plan.probe, plan.probe + PREFIX_END);
    const matches = new Map<string, IndexedMessage>();
    let scanned = 0;
    const cursor = index.openCursor(range);
    const finish = () =>
      resolve([...matches.values()].toSorted((a, b) => b.timestamp - a.timestamp).slice(0, limit));
    cursor.onerror = () => reject(cursor.error);
    cursor.onsuccess = () => {
      const current = cursor.result;
      if (!current || scanned >= MAX_CANDIDATES) return finish();
      scanned += 1;
      const entry = current.value as IndexedMessage;
      if (matchesPlan(entry, plan)) matches.set(entry.key, entry);
      current.continue();
    };
  });

export const openSearchDb = async (account: string): Promise<SearchDb> => {
  const db = await openDatabase(account);
  return {
    put: (entries) => (entries.length === 0 ? Promise.resolve() : putAll(db, entries)),
    known: (keys) => knownOf(db, keys),
    search: (plan, limit) => searchIn(db, plan, limit),
    count: () => requestOf(db.transaction(MESSAGES).objectStore(MESSAGES).count()),
    readPage: (after, limit) =>
      requestOf(
        db
          .transaction(MESSAGES)
          .objectStore(MESSAGES)
          .getAll(after === undefined ? undefined : IDBKeyRange.lowerBound(after, true), limit),
      ) as Promise<IndexedMessage[]>,
    crawlState: (target) =>
      requestOf(db.transaction(CRAWL).objectStore(CRAWL).get(target)) as Promise<
        CrawlState | undefined
      >,
    saveCrawlState: async (state) => {
      const tx = db.transaction(CRAWL, "readwrite");
      tx.objectStore(CRAWL).put(state);
      await finished(tx);
    },
    close: () => db.close(),
  };
};
