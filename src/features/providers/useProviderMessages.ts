/** Mensagens de uma conversa do WhatsApp/Telegram: página a página para trás, pelo sidecar. */
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import type { ExternalProvider } from "@core/sidecar/sidecarTypes";
import { useProviderStore } from "@stores/useProviderStore";
import { loadMessages, sendProviderMessage } from "@features/providers/providerService";

const PAGE_SIZE = 50;

export const useProviderMessages = (provider: ExternalProvider, chatId: string | undefined) => {
  const available = useProviderStore((s) => s.available);
  return useInfiniteQuery({
    queryKey: ["provider-messages", provider, chatId],
    enabled: !!chatId && available,
    staleTime: 30_000,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => loadMessages(provider, chatId ?? "", pageParam),
    // A página traz da mais antiga para a mais nova: a próxima começa antes da primeira.
    getNextPageParam: (last) => (last.length < PAGE_SIZE ? undefined : last[0]?.id),
  });
};

export const useSendProviderMessage = (provider: ExternalProvider) =>
  useMutation({
    mutationFn: ({
      chatId,
      text,
      replyToId,
    }: {
      chatId: string;
      text: string;
      replyToId?: string;
    }) => sendProviderMessage(provider, chatId, text, replyToId),
  });
