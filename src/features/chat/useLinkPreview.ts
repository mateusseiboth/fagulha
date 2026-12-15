/** Prévia de um link, uma busca por link enquanto o app está aberto. Desligada nas configurações: nenhuma. */
import { useQuery } from "@tanstack/react-query";
import { platform } from "@lib/platform";
import { useSettingsStore } from "@stores/useSettingsStore";

const HOUR_MS = 60 * 60 * 1000;

export const useLinkPreview = (url: string | undefined) => {
  const enabled = useSettingsStore((s) => s.linkPreviews);
  return useQuery({
    queryKey: ["link-preview", url],
    queryFn: () => platform.linkPreview(url ?? ""),
    enabled: enabled && !!url,
    staleTime: Infinity,
    gcTime: HOUR_MS,
    // Página fora do ar ou sem resposta: fica sem cartão, sem tentar de novo a cada rolagem.
    retry: false,
  });
};
