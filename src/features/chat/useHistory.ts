/**
 * Histórico da conversa, página a página para trás. A fonte é o banco deste computador
 * (`@features/history/localHistory`); o servidor (MAM) só sincroniza:
 *  - ao abrir: as guardadas mais novas aparecem na hora, e o servidor traz o que chegou depois,
 *    do mais novo para trás até encostar no que o banco já tinha;
 *  - rolando para cima: o banco primeiro; o servidor só quando o banco acabou.
 * Tudo o que vem do servidor entra na store e por ela é gravado no banco.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { anchorOf, serverAnchorOf } from "@core/chat/timeline";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { platform } from "@lib/platform";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { readLocalBefore } from "@features/history/localHistory";
import { getSession } from "@features/xmpp/xmppRuntime";
import type { XmppSession } from "@core/xmpp/xmppSession";

/** Mensagens lidas do banco por vez: é leitura local, pode ser mais que a página do servidor. */
const LOCAL_PAGE = 100;
/** Ao abrir, quantas páginas do servidor no máximo para alcançar o que o banco já tinha. */
const SYNC_MAX_PAGES = 10;

interface PageParam {
  newest: boolean;
  /** O servidor já disse que não tem nada mais antigo: daqui para trás é só o banco. */
  serverDone: boolean;
}

interface HistoryPage {
  done: boolean;
  serverDone: boolean;
}

const dateOf = (message: ChatMessage | undefined) =>
  message ? new Date(message.timestamp).toLocaleString("pt-BR") : "nenhuma";

/** Diagnóstico de "a conversa veio vazia": quanto o servidor devolveu, sem texto de mensagem. */
const logPage = (conversationId: string, page: { messages: ChatMessage[]; complete: boolean }) =>
  void platform.writeLog(
    "HISTORICO",
    `${conversationId}: ${page.messages.length} mensagens, mais antiga ${dateOf(page.messages[0])}, ` +
      `fim do arquivo: ${page.complete ? "sim" : "não"}`,
  );

const listOf = (conversationId: string) => useChatStore.getState().messages[conversationId] ?? [];

const knownIdsOf = (conversationId: string) =>
  new Set(
    listOf(conversationId).flatMap((m) => [m.id, m.serverId ?? m.id, m.correctionId ?? m.id]),
  );

const addFromHistory = (messages: ChatMessage[]) =>
  useChatStore.getState().addMessages(messages, { fromHistory: true });

const loadLocal = async (conversationId: string, before: number) => {
  const known = knownIdsOf(conversationId);
  const messages = await readLocalBefore(conversationId, before, LOCAL_PAGE, (id) => known.has(id));
  addFromHistory(messages);
  return messages;
};

/**
 * Do mais novo do servidor para trás, até a página que emenda no que o banco já tinha. Sem nada
 * guardado, uma página só (como antes). Devolve se o servidor chegou ao começo.
 */
const syncNewest = async (
  session: XmppSession,
  conversationId: string,
  kind: ConversationKind,
  hadLocal: boolean,
) => {
  const known = knownIdsOf(conversationId);
  let before: string | undefined;
  for (let page = 1; page <= SYNC_MAX_PAGES; page += 1) {
    const result = await session.loadHistory({
      conversationId,
      kind,
      ...(before ? { before } : {}),
    });
    logPage(conversationId, result);
    addFromHistory(result.messages);
    // Emendou quando a mais antiga da página já estava aqui: entre ela e a mais nova não sobra
    // buraco. Só "ter uma conhecida" não basta: a lista lateral já trouxe a última de cada contato.
    const oldest = result.messages[0];
    const reached = !hadLocal || (!!oldest && known.has(oldest.id));
    if (result.complete || reached || !result.first) return result.complete;
    before = result.first;
  }
  return false;
};

const onlineSession = () =>
  useAccountStore.getState().status === "online" ? getSession() : undefined;

const loadNewest = async (conversationId: string, kind: ConversationKind) => {
  await loadLocal(conversationId, Infinity);
  // Na reconexão o banco não traz nada novo (a tela já tem tudo), mas há o que alcançar.
  const hadLocal = anchorOf(listOf(conversationId)) !== undefined;
  const session = onlineSession();
  const serverDone = session ? await syncNewest(session, conversationId, kind, hadLocal) : false;
  return { done: false, serverDone };
};

const finish = (conversationId: string): HistoryPage => {
  useChatStore.getState().setHistoryComplete(conversationId, true);
  return { done: true, serverDone: true };
};

/** Uma página do MAM antes da mais antiga que o servidor pode ter (o Spark importado não conta). */
const loadServerOlder = async (
  session: XmppSession,
  conversationId: string,
  kind: ConversationKind,
) => {
  const anchor = serverAnchorOf(listOf(conversationId));
  const known = knownIdsOf(conversationId);
  const end = anchor ? new Date(anchor.archivedAt ?? anchor.timestamp).toISOString() : undefined;
  const page = await session.loadOlder({
    conversationId,
    kind,
    ...(end ? { end } : {}),
    isKnown: (m) => known.has(m.id),
  });
  logPage(conversationId, page);
  addFromHistory(page.messages);
  return page;
};

const isFromConversation = (message: ChatMessage) => !message.importedFrom;

/**
 * Antes da mais antiga da tela: o banco. Se ele acabou, ou só tem o Spark importado (anterior ao
 * servidor, ou que o servidor não tem), o servidor completa o que falta antes dele.
 */
const loadOlderPage = async (
  conversationId: string,
  kind: ConversationKind,
  serverDone: boolean,
): Promise<HistoryPage> => {
  const before = anchorOf(listOf(conversationId))?.timestamp ?? Infinity;
  const local = await loadLocal(conversationId, before);
  const more = local.length > 0;
  if (local.some(isFromConversation)) return { done: false, serverDone };
  if (serverDone) return more ? { done: false, serverDone } : finish(conversationId);
  const session = onlineSession();
  // Sem conexão: segue enquanto o banco tiver o que ler. Ao reconectar a consulta recomeça.
  if (!session) return { done: !more, serverDone };
  const page = await loadServerOlder(session, conversationId, kind);
  if (!page.complete) return { done: false, serverDone: false };
  return more ? { done: false, serverDone: true } : finish(conversationId);
};

export const useHistory = (conversationId: string | undefined, kind: ConversationKind) => {
  const online = useAccountStore((s) => s.status === "online");
  return useInfiniteQuery({
    // Reconectar recomeça: o que chegou com a conexão caída vem do servidor.
    queryKey: ["history", conversationId, online],
    enabled: !!conversationId,
    staleTime: Infinity,
    initialPageParam: { newest: true, serverDone: false } as PageParam,
    queryFn: ({ pageParam }): Promise<HistoryPage> => {
      if (!conversationId) return Promise.resolve({ done: true, serverDone: true });
      return pageParam.newest
        ? loadNewest(conversationId, kind)
        : loadOlderPage(conversationId, kind, pageParam.serverDone);
    },
    getNextPageParam: (last): PageParam | undefined =>
      last.done ? undefined : { newest: false, serverDone: last.serverDone },
  });
};
