/**
 * Figurinha grande (`dinosticker:v2`) buscada no PubSub do servidor. Fica no cache da tela enquanto
 * o app está aberto: a mesma figurinha repetida na conversa é baixada uma vez.
 */
import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { StickerRef } from "@core/dino/dinoContent";
import { getSession } from "@features/xmpp/xmppRuntime";

type PubsubRef = Extract<StickerRef, { source: "pubsub" }>;

const stickerKey = (hash: string) => ["sticker-pubsub", hash] as const;

export const usePubsubSticker = (ref: PubsubRef) =>
  useQuery({
    queryKey: stickerKey(ref.hash),
    queryFn: async () => {
      const session = getSession();
      if (!session) throw new Error("Sem conexão.");
      return session.stickers.fetch(ref);
    },
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: 1,
  });

/** Quem enviou já tem o arquivo: aparece na hora, sem baixar de volta. */
export const primeStickerCache = (
  queryClient: QueryClient,
  ref: StickerRef,
  { mime, data }: { mime: string; data: string },
) => {
  if (ref.source !== "pubsub") return;
  queryClient.setQueryData(stickerKey(ref.hash), { mime, data });
};
