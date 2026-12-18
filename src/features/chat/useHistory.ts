/** Histórico do servidor (MAM), página a página para trás. As mensagens vão para a store. */
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { platform } from "@lib/platform";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { getSession } from "@features/xmpp/xmppRuntime";

const dateOf = (message: ChatMessage | undefined) =>
  message ? new Date(message.timestamp).toLocaleString("pt-BR") : "nenhuma";

/** Diagnóstico de "a conversa veio vazia": quanto o servidor devolveu, sem texto de mensagem. */
const logPage = (conversationId: string, page: { messages: ChatMessage[]; complete: boolean }) =>
  void platform.writeLog(
    "HISTORICO",
    `${conversationId}: ${page.messages.length} mensagens, mais antiga ${dateOf(page.messages[0])}, ` +
      `fim do arquivo: ${page.complete ? "sim" : "não"}`,
  );

export const useHistory = (conversationId: string | undefined, kind: ConversationKind) => {
  const online = useAccountStore((s) => s.status === "online");
  return useInfiniteQuery({
    queryKey: ["history", conversationId],
    enabled: !!conversationId && online,
    staleTime: Infinity,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const session = getSession();
      if (!session || !conversationId) return { complete: true, first: undefined };
      const known = new Set(
        (useChatStore.getState().messages[conversationId] ?? []).flatMap((m) => [
          m.id,
          m.serverId ?? m.id,
          m.correctionId ?? m.id,
        ]),
      );
      const page = await session.loadOlder({
        conversationId,
        kind,
        ...(pageParam ? { before: pageParam } : {}),
        isKnown: (m) => known.has(m.id),
      });
      logPage(conversationId, page);
      useChatStore.getState().addMessages(page.messages, { fromHistory: true });
      useChatStore.getState().setHistoryComplete(conversationId, page.complete);
      return { complete: page.complete, first: page.first };
    },
    getNextPageParam: (last) => (last.complete ? undefined : last.first),
  });
};
