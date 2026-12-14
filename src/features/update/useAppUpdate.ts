/**
 * Atualização automática: consulta o servidor ao abrir e a cada 5 minutos. Instalar baixa, confere a
 * assinatura e reinicia o app. No `tauri dev` e no navegador não consulta.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  INITIAL_UPDATE_PROGRESS,
  applyDownloadEvent,
  type UpdateProgress,
} from "@core/update/updateProgress";
import { platform, type AvailableUpdate } from "@lib/platform";

const CHECK_INTERVAL_MS = 5 * 60_000;

export const useAvailableUpdate = () =>
  useQuery({
    queryKey: ["app-update"],
    // React Query não aceita `undefined` como resultado: `null` é "nada novo".
    queryFn: async () => (await platform.checkUpdate()) ?? null,
    enabled: platform.name === "tauri" && !import.meta.env.DEV,
    staleTime: CHECK_INTERVAL_MS,
    refetchInterval: CHECK_INTERVAL_MS,
    retry: false,
  });

export const useAppVersion = () =>
  useQuery({
    queryKey: ["app-version"],
    queryFn: async () => (await platform.appVersion()) ?? null,
  });

export const useInstallUpdate = () => {
  const [progress, setProgress] = useState<UpdateProgress>(INITIAL_UPDATE_PROGRESS);
  const install = useMutation({
    mutationFn: async (update: AvailableUpdate) => {
      await update.downloadAndInstall((event) =>
        setProgress((current) => applyDownloadEvent(current, event)),
      );
      await platform.relaunch();
    },
  });
  return { ...install, progress };
};
