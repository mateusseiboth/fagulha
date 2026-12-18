/**
 * Índice da busca em todas as conversas e cópia do servidor no banco local de mensagens
 * (`@features/history/localHistory`). Duas fontes, as duas já decifradas:
 *  - ao vivo: tudo que entra na store (`onMessagesAdded`);
 *  - histórico: o meu arquivo inteiro (todas as diretas numa leitura só) e o de cada sala, página a
 *    página para trás, até o começo. Continua de onde parou na próxima vez.
 * Na volta, antes de seguir para trás, lê do mais novo até alcançar o que já tinha lido: o que
 * chegou com o app fechado entra também.
 */
import { useEffect } from "react";
import { toIndexed, type IndexedMessage, type SearchPlan } from "@core/search/messageIndex";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { platform } from "@lib/platform";
import { openSearchDb, type CrawlState, type SearchDb } from "@lib/searchDb";
import { currentAccount, useAccountStore } from "@stores/useAccountStore";
import { saveMessages } from "@features/history/localHistory";
import { onMessagesAdded, useChatStore } from "@stores/useChatStore";
import { useSearchIndexStore } from "@stores/useSearchIndexStore";
import { getSession } from "@features/xmpp/xmppRuntime";

const FLUSH_MS = 1000;
/** Logo depois de conectar o app ainda monta a lista lateral e entra nas salas. */
const SETTLE_MS = 20_000;
/** Entre uma página e outra: o servidor e a tela não sentem a leitura. */
const PAGE_PAUSE_MS = 300;

interface CrawlTarget {
  id: string;
  target: { room?: string };
}

interface ArchivePage {
  messages: ChatMessage[];
  first?: string;
  complete: boolean;
}

let opened: { account: string; db: Promise<SearchDb> } | undefined;

/** Um banco por conta: trocar de conta no mesmo computador não mistura as mensagens. */
const dbOf = (account: string) => {
  if (opened?.account === account) return opened.db;
  void opened?.db.then((db) => db.close());
  opened = { account, db: openSearchDb(account) };
  return opened.db;
};

const currentDb = () => dbOf(currentAccount());

const refreshTotal = async () =>
  useSearchIndexStore.getState().setTotal(await (await currentDb()).count());

export const searchEverywhere = async (plan: SearchPlan, limit: number) =>
  (await currentDb()).search(plan, limit);

const entriesOf = (messages: readonly ChatMessage[]) =>
  messages.flatMap((message) => toIndexed(message) ?? []);

const log = (line: string) => void platform.writeLog("BUSCA", line);

// ── Ao vivo ──────────────────────────────────────────────────────────────────────

const pending: IndexedMessage[] = [];

const flush = async () => {
  const batch = pending.splice(0);
  if (batch.length === 0) return;
  await (await currentDb()).put(batch);
  await refreshTotal();
};

/** Entrada direta no índice, fora da store (histórico importado do Spark). */
export const indexMessages = async (messages: readonly ChatMessage[]) => {
  await (await currentDb()).put(entriesOf(messages));
  await refreshTotal();
};

// ── Histórico ────────────────────────────────────────────────────────────────────

const pause = () => new Promise((resolve) => setTimeout(resolve, PAGE_PAUSE_MS));

/**
 * Versão da leitura: trocar faz o arquivo inteiro ser lido de novo uma vez. A 2 passou a gravar no
 * banco local de mensagens também (a 1 só indexava o texto, sem as figurinhas).
 */
const CRAWL_VERSION = "v2";

const targetsOf = (): CrawlTarget[] => [
  { id: `${CRAWL_VERSION}:me`, target: {} },
  ...useChatStore
    .getState()
    .bookmarks.map((b) => ({ id: `${CRAWL_VERSION}:${b.room}`, target: { room: b.room } })),
];

const loadPage = (target: CrawlTarget, before?: string): Promise<ArchivePage> => {
  const session = getSession();
  if (!session) throw new Error("sem conexão");
  return session.loadArchivePage(target.target, before);
};

const newestOf = (page: ArchivePage) => page.messages.at(-1)?.timestamp;
const oldestOf = (page: ArchivePage) => page.messages[0]?.timestamp ?? 0;
const isLastPage = (page: ArchivePage) => page.complete || !page.first;

const indexPage = async (db: SearchDb, page: ArchivePage) => {
  await saveMessages(page.messages);
  await db.put(entriesOf(page.messages));
  await refreshTotal();
  await pause();
};

/** Do mais novo para trás, até a página que já alcança o que foi lido da outra vez. */
const syncHead = async (
  db: SearchDb,
  target: CrawlTarget,
  state: CrawlState,
  stopped: () => boolean,
) => {
  const first = await loadPage(target);
  await indexPage(db, first);
  let page = first;
  while (!stopped() && !isLastPage(page) && oldestOf(page) > (state.headAt ?? 0)) {
    page = await loadPage(target, page.first);
    await indexPage(db, page);
  }
  return newestOf(first) ?? state.headAt;
};

/** Para trás a partir de onde parou, até o começo do arquivo. Guarda o ponto a cada página. */
const crawlTail = async (
  db: SearchDb,
  target: CrawlTarget,
  start: CrawlState,
  stopped: () => boolean,
) => {
  let state = start;
  while (!stopped() && !state.complete) {
    const page = await loadPage(target, state.before);
    await indexPage(db, page);
    // Na primeira leitura, a primeira página é a mais nova: é ela que marca até onde já se leu.
    const headAt = state.headAt ?? newestOf(page);
    state = {
      target: target.id,
      complete: isLastPage(page),
      ...(page.first ? { before: page.first } : {}),
      ...(headAt === undefined ? {} : { headAt }),
    };
    await db.saveCrawlState(state);
  }
};

const crawlTarget = async (db: SearchDb, target: CrawlTarget, stopped: () => boolean) => {
  const saved = await db.crawlState(target.id);
  if (!saved) return crawlTail(db, target, { target: target.id, complete: false }, stopped);
  const headAt = await syncHead(db, target, saved, stopped);
  const state = { ...saved, ...(headAt ? { headAt } : {}) };
  await db.saveCrawlState(state);
  await crawlTail(db, target, state, stopped);
};

const crawlAll = async (stopped: () => boolean) => {
  const db = await currentDb();
  useSearchIndexStore.getState().setCrawling(true);
  for (const target of targetsOf()) {
    if (stopped()) break;
    await crawlTarget(db, target, stopped).catch((error: Error) =>
      log(`histórico de ${target.id} parou: ${error.message}`),
    );
  }
  useSearchIndexStore.getState().setCrawling(false);
};

/** Liga o índice: ao vivo sempre, histórico a cada conexão (depois de assentar). */
export const useMessageIndexer = () =>
  useEffect(() => {
    const stopLive = onMessagesAdded((messages) => pending.push(...entriesOf(messages)));
    const flushTimer = window.setInterval(() => void flush().catch(() => undefined), FLUSH_MS);
    let run: { stopped: boolean } | undefined;
    let settleTimer: number | undefined;

    const startCrawl = () => {
      const current = { stopped: false };
      run = current;
      void crawlAll(() => current.stopped);
    };
    const stopCrawl = () => {
      window.clearTimeout(settleTimer);
      if (run) run.stopped = true;
      run = undefined;
    };
    const onStatus = (online: boolean) => {
      stopCrawl();
      if (online) settleTimer = window.setTimeout(startCrawl, SETTLE_MS);
    };

    let wasOnline = false;
    const stopStatus = useAccountStore.subscribe((s) => {
      const online = s.status === "online";
      if (online === wasOnline) return;
      wasOnline = online;
      onStatus(online);
    });
    wasOnline = useAccountStore.getState().status === "online";
    onStatus(wasOnline);
    void refreshTotal().catch(() => undefined);

    return () => {
      stopLive();
      stopStatus();
      stopCrawl();
      window.clearInterval(flushTimer);
      void flush().catch(() => undefined);
    };
  }, []);
