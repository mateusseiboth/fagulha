/** Ao abrir a conversa, traz de volta o que foi importado do Spark para ela. */
import { useQuery } from "@tanstack/react-query";
import { currentAccount } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { listSparkMessages } from "@features/spark/sparkHistory";

export const SPARK_HISTORY_KEY = "spark-history";

export const useSparkHistory = (conversationId: string | undefined) =>
  useQuery({
    queryKey: [SPARK_HISTORY_KEY, conversationId],
    enabled: !!conversationId,
    staleTime: Infinity,
    queryFn: async () => {
      const messages = await listSparkMessages(currentAccount(), conversationId ?? "");
      useChatStore.getState().addMessages(messages, { fromHistory: true });
      return messages.length;
    },
  });
