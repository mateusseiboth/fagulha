/** Ao abrir a conversa, traz de volta os arquivos trocados em sessões anteriores. */
import { useQuery } from "@tanstack/react-query";
import { restoreFileRecords } from "@features/transfer/fileActions";
import { listFileRecords } from "@features/transfer/fileHistory";

export const useFileHistory = (conversationId: string | undefined) =>
  useQuery({
    queryKey: ["file-history", conversationId],
    enabled: !!conversationId,
    staleTime: Infinity,
    queryFn: async () => {
      const records = await listFileRecords(conversationId ?? "");
      restoreFileRecords(records);
      return records;
    },
  });
