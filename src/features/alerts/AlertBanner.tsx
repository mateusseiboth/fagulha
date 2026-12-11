import { BellRing, X } from "lucide-react";
import { formatMessageTime } from "@core/chat/preview";
import { useChatStore } from "@stores/useChatStore";

/** Alerta do servidor (mensagem `headline`): fica no topo até o usuário fechar. */
export const AlertBanner = () => {
  const alerts = useChatStore((s) => s.alerts);
  const dismiss = useChatStore((s) => s.dismissAlert);
  if (alerts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed top-4 left-1/2 z-40 flex w-[min(560px,90vw)] -translate-x-1/2 flex-col gap-2">
      {alerts.map((alert, i) => (
        <div
          key={`${alert.timestamp}-${i}`}
          className="pointer-events-auto flex animate-pop-in items-start gap-3 rounded-2xl border border-ember-500/30 bg-ink-850/95 p-4 shadow-2xl shadow-black/50 backdrop-blur"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-ember-500/15 text-ember-400">
            <BellRing className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{alert.subject ?? "Alerta"}</p>
            <p className="selectable text-sm whitespace-pre-wrap text-ink-300">{alert.text}</p>
            <p className="mt-1 text-[11px] text-ink-500">{formatMessageTime(alert.timestamp)}</p>
          </div>
          <button
            onClick={() => dismiss(alert)}
            className="text-ink-500 hover:text-ink-200"
            aria-label="Fechar alerta"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
