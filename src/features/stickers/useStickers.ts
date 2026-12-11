/** Figurinhas da biblioteca local: listar, importar arquivos, salvar as recebidas e remover. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  importSticker,
  isStickerFile,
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
  const saveMutation = useMutation({ mutationFn: saveReceivedSticker, onSuccess: refresh });
  const removeMutation = useMutation({ mutationFn: removeSticker, onSuccess: refresh });
  return {
    ...query,
    importStickers: importMutation.mutateAsync,
    saveReceived: saveMutation.mutate,
    isSaved: saveMutation.isSuccess,
    removeSticker: removeMutation.mutate,
    isImporting: importMutation.isPending,
  };
};
