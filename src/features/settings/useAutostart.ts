/** Abrir com o sistema: ligado na primeira vez que o app roda; depois, a escolha da pessoa. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { platform } from "@lib/platform";
import { useSettingsStore } from "@stores/useSettingsStore";

const AUTOSTART_KEY = ["autostart"];

export const useAutostart = () => {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: AUTOSTART_KEY, queryFn: () => platform.isAutostartEnabled() });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => platform.setAutostart(enabled),
    onSettled: () => queryClient.invalidateQueries({ queryKey: AUTOSTART_KEY }),
  });
  return { ...query, toggle };
};

export const useAutostartDefault = () =>
  useEffect(() => {
    const settings = useSettingsStore.getState();
    // No `tauri dev` registraria o binário de desenvolvimento no início do sistema.
    if (settings.autostartConfigured || platform.name !== "tauri" || import.meta.env.DEV) return;
    void platform
      .setAutostart(true)
      .then(() => useSettingsStore.getState().markAutostartConfigured())
      .catch((error: unknown) => console.warn("[Fagulha] início automático", error));
  }, []);
