/**
 * Miniatura de uma imagem salva, gerada pelo Rust. O webview decodifica no tamanho do arquivo: um
 * print grande mostrado num balão de 288 px gastava 7,6 MB. `url` fica vazio enquanto a miniatura
 * não chega; se ela falhar, é o original (`fallback`).
 */
import { useQuery } from "@tanstack/react-query";
import { platform } from "@lib/platform";

export const useThumbnail = (path: string | undefined, fallback: string | undefined) => {
  const query = useQuery({
    queryKey: ["thumbnail", path],
    enabled: !!path,
    staleTime: Infinity,
    retry: false,
    queryFn: () => platform.thumbnailUrl(path ?? ""),
  });
  return { ...query, url: path && !query.isError ? query.data : fallback };
};
