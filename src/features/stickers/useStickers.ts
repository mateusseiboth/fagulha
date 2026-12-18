/** Figurinhas da biblioteca local: listar, importar arquivos, salvar as recebidas e remover. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  hashOfSticker,
  importSticker,
  isStickerFile,
  listStickerHashes,
  listStickers,
  removeSticker,
  saveReceivedSticker,
} from "@features/stickers/stickerLibrary";

const KEY = ["stickers"];

export const useStickers = () => {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const query = useQuery({ queryKey: KEY, queryFn: listStickers });
  const importMutation = useMutation({
    mutationFn: (files: File[]) => Promise.all(files.filter(isStickerFile).map(importSticker)),
    onSuccess: refresh,
  });
  const removeMutation = useMutation({ mutationFn: removeSticker, onSuccess: refresh });
  return {
    ...query,
    importStickers: importMutation.mutateAsync,
    removeSticker: removeMutation.mutate,
    isImporting: importMutation.isPending,
  };
};

type StickerFile = { mime: string; data: string };

/**
 * Figurinha recebida: já está na coleção? Compara pelo hash, sem carregar a coleção inteira (eram
 * megabytes de base64 na memória para cada figurinha na tela). A chave usa só o tamanho e o fim
 * do base64: a figurinha inteira na chave seria serializada a cada desenho.
 */
export const useSaveSticker = (sticker: StickerFile) => {
  const queryClient = useQueryClient();
  const hashes = useQuery({ queryKey: [...KEY, "hashes"], queryFn: listStickerHashes });
  const hash = useQuery({
    queryKey: ["sticker-hash", sticker.data.length, sticker.data.slice(-64)],
    queryFn: () => hashOfSticker(sticker.data),
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: saveReceivedSticker,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
  return {
    ...save,
    isSaved: !!hash.data && !!hashes.data?.includes(hash.data),
    save: () => save.mutate(sticker),
  };
};
