import type { ContactShow } from "@core/xmpp/stanzas/presence";
import { cn } from "@lib/cn";

const COLORS: Record<ContactShow, string> = {
  chat: "bg-emerald-400",
  online: "bg-emerald-400",
  away: "bg-amber-400",
  xa: "bg-orange-400",
  dnd: "bg-red-500",
  offline: "bg-ink-600",
};

export const PresenceDot = ({ show, className }: { show: ContactShow; className?: string }) => (
  <span className={cn("block size-3 rounded-full", COLORS[show], className)} />
);
