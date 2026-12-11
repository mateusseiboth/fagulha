/** Número de não lidas no ícone da barra de tarefas (Windows). */
import { useEffect } from "react";
import { badgeLabelOf, taskbarUnread } from "@core/chat/unreadBadge";
import { platform } from "@lib/platform";
import { useUiStore } from "@stores/useUiStore";
import { useUnreadCounts } from "@features/notifications/useUnreadCounts";

const showBadge = (label?: string) =>
  void platform
    .setUnreadBadge(label)
    .catch((e: unknown) => console.error("[ÍCONE] não lidas na barra de tarefas", e));

export const useTaskbarBadge = () => {
  const externalVisible = useUiStore((s) => s.externalVisible);
  const label = badgeLabelOf(taskbarUnread(useUnreadCounts(), externalVisible));

  useEffect(() => showBadge(label), [label]);
  // Saiu da conta: o ícone volta ao normal.
  useEffect(() => () => showBadge(), []);
};
