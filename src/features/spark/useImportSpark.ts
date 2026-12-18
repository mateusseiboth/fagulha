/**
 * Importa a pasta de histórico do Spark: cada transcript vai para a conversa do contato dele.
 *
 * O transcript não tem id de mensagem (só para, de, corpo e hora). Por isso cada conversa é
 * comparada com o arquivo do servidor no mesmo período: o que o servidor já tem não é guardado
 * (aparece uma vez só, com o id do servidor), e o que ele não tem entra no banco de mensagens
 * deste computador, como qualquer outra mensagem.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { withoutServerTwins } from "@core/chat/messageTwins";
import { parseSparkTranscript } from "@core/chat/sparkTranscript";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import type { XmppSession } from "@core/xmpp/xmppSession";
import { platform } from "@lib/platform";
import { currentAccount } from "@stores/useAccountStore";
import { saveMessages } from "@features/history/localHistory";
import { indexMessages } from "@features/search/messageIndexer";
import { getSession } from "@features/xmpp/xmppRuntime";

export interface SparkImportResult {
  files: number;
  conversations: number;
  added: number;
  /** Já estavam no servidor: não foram guardadas de novo. */
  onServer: number;
}

/** Margem na consulta ao servidor: a comparação aceita 2 min de diferença de relógio. */
const RANGE_MARGIN_MS = 10 * 60_000;

export class SparkOfflineError extends Error {
  constructor() {
    super("Conecte ao servidor para importar.");
    this.name = new.target.name;
  }
}

const requireSession = () => {
  const session = getSession();
  if (!session) throw new SparkOfflineError();
  return session;
};

const groupByConversation = (messages: readonly ChatMessage[]) =>
  messages.reduce((groups, m) => {
    const list = groups.get(m.conversationId) ?? [];
    list.push(m);
    return groups.set(m.conversationId, list);
  }, new Map<string, ChatMessage[]>());

/** Sem `Math.min(...lista)`: conversa de anos estoura a pilha com espalhamento. */
const timeRangeOf = (messages: readonly ChatMessage[]) =>
  messages.reduce(
    (range, m) => ({
      start: Math.min(range.start, m.timestamp - RANGE_MARGIN_MS),
      end: Math.max(range.end, m.timestamp + RANGE_MARGIN_MS),
    }),
    { start: Infinity, end: -Infinity },
  );

const missingOnServer = async (session: XmppSession, jid: string, imported: ChatMessage[]) => {
  const server = await session.loadArchiveRange({ jid, ...timeRangeOf(imported) });
  return withoutServerTwins(imported, server);
};

const importFolder = async (): Promise<SparkImportResult | undefined> => {
  const session = requireSession();
  const account = currentAccount();
  const files = await platform.pickSparkTranscripts(account);
  if (!files) return undefined;
  const parsed = (await Promise.all(files.map((f) => parseSparkTranscript(f, account)))).flat();
  const missing: ChatMessage[] = [];
  for (const [jid, imported] of groupByConversation(parsed))
    missing.push(...(await missingOnServer(session, jid, imported)));
  const added = await saveMessages(missing);
  await indexMessages(missing);
  const onServer = parsed.length - missing.length;
  void platform.writeLog(
    "SPARK",
    `${files.length} arquivos, ${parsed.length} mensagens: ${onServer} já no servidor, ${added} novas`,
  );
  return {
    files: files.length,
    conversations: new Set(parsed.map((m) => m.conversationId)).size,
    added,
    onServer,
  };
};

export const useImportSpark = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: importFolder,
    // A conversa aberta relê do banco e passa a mostrar o que acabou de entrar.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["history"] }),
  });
};
