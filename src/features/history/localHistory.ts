/**
 * Banco de mensagens deste computador (`@lib/messageDb`): tudo o que entra na store (ao vivo, do
 * servidor, enviado por mim) é gravado aqui, e a conversa abre daqui. O servidor só completa.
 *
 * Na primeira vez, o índice da busca (que já guardava o texto decifrado de tudo) é copiado para
 * cá: é assim que volta a mensagem que o servidor nunca arquivou. O histórico do Spark importado
 * antes deste banco existir também é copiado, uma vez.
 */
import { useEffect } from "react";
import { fromIndexed, isStorable, toStored } from "@core/chat/storedMessages";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { openMessageDb, type MessageDb } from "@lib/messageDb";
import { platform } from "@lib/platform";
import { openSearchDb } from "@lib/searchDb";
import { currentAccount } from "@stores/useAccountStore";
import { onMessagesAdded } from "@stores/useChatStore";
import { forEachSparkConversation } from "@features/spark/sparkHistory";

const SEED_FLAG = "seeded-from-search";
const SPARK_FLAG = "copied-from-spark";
const SEED_PAGE = 500;

let opened: { account: string; db: Promise<MessageDb> } | undefined;

/** Um banco por conta: trocar de conta no mesmo computador não mistura as mensagens. */
const dbOf = (account: string) => {
  if (opened?.account === account) return opened.db;
  void opened?.db.then((db) => db.close());
  opened = { account, db: openMessageDb(account) };
  return opened.db;
};

const currentDb = () => dbOf(currentAccount());

const log = (line: string) => void platform.writeLog("MENSAGENS", line);

/** Devolve quantas eram novas (a importação do Spark mostra o número). */
export const saveMessages = async (messages: readonly ChatMessage[]) =>
  (await currentDb()).put(messages.filter(isStorable).map(toStored));

/** As mensagens guardadas da conversa até `before` (inclusive), das mais antigas para as novas. */
export const readLocalBefore = async (
  conversationId: string,
  before: number,
  limit: number,
  isKnown: (id: string) => boolean,
) =>
  (await (await currentDb()).readBefore(conversationId, before, limit, isKnown)).map(
    (entry) => entry.message,
  );

/** Copia o índice da busca, aos poucos, sem trocar o que o banco já tem completo. */
const seedFromSearch = async (db: MessageDb, account: string) => {
  const search = await openSearchDb(account);
  let copied = 0;
  try {
    let page = await search.readPage(undefined, SEED_PAGE);
    while (page.length > 0) {
      const entries = page.flatMap((entry) => fromIndexed(entry) ?? []);
      await db.putMissing(entries);
      copied += entries.length;
      page = await search.readPage(page.at(-1)?.key, SEED_PAGE);
    }
  } finally {
    search.close();
  }
  await db.setFlag(SEED_FLAG);
  log(`índice da busca copiado: ${copied} mensagens`);
};

/** O banco antigo do Spark fica como estava: só deixa de ser lido. */
const copyFromSpark = async (db: MessageDb, account: string) => {
  let copied = 0;
  await forEachSparkConversation(account, async (messages) => {
    copied += await db.putMissing(messages.map(toStored));
  });
  await db.setFlag(SPARK_FLAG);
  log(`histórico do Spark copiado: ${copied} mensagens`);
};

/** Cópias de uma vez só, cada uma com a sua marca no banco. */
const ONE_TIME_COPIES = [
  { flag: SEED_FLAG, run: seedFromSearch },
  { flag: SPARK_FLAG, run: copyFromSpark },
];

const seedOnce = async () => {
  const account = currentAccount();
  const db = await dbOf(account);
  for (const copy of ONE_TIME_COPIES) if (!(await db.flag(copy.flag))) await copy.run(db, account);
};

/** Liga a gravação: tudo o que entra na store vai para o banco deste computador. */
export const useLocalHistory = () =>
  useEffect(() => {
    void seedOnce().catch((error: Error) => log(`cópia inicial falhou: ${error.message}`));
    return onMessagesAdded(
      (messages) =>
        void saveMessages(messages).catch((error: Error) =>
          log(`gravação falhou: ${error.message}`),
        ),
    );
  }, []);
