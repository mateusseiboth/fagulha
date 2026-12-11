/** Histórico do servidor (MAM), página a página para trás. As mensagens vão para a store. */
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { getSession } from "@features/xmpp/xmppRuntime";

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
      useChatStore.getState().addMessages(page.messages, { fromHistory: true });
      useChatStore.getState().setHistoryComplete(conversationId, page.complete);
      return { complete: page.complete, first: page.first };
    },
    getNextPageParam: (last) => (last.complete ? undefined : last.first),
  });
};
