import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PRESENCE_LABEL } from "@core/chat/preview";
import type { PresenceShow } from "@core/presence/presencePolicy";
import { Avatar } from "@components/ui/Avatar";
import { Input } from "@components/ui/Input";
import { PresenceDot } from "@components/ui/PresenceDot";
import { cn } from "@lib/cn";
import { useAccountStore } from "@stores/useAccountStore";
import { usePresenceStore } from "@stores/usePresenceStore";
import { useSettingsStore } from "@stores/useSettingsStore";
import { useLogout } from "@features/auth/useXmppLogin";

const CHOICES: PresenceShow[] = ["online", "away", "dnd", "xa"];

export const PresenceMenu = () => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const me = useAccountStore((s) => s.me) ?? "";
  const nick = useAccountStore((s) => s.saved.nick || s.saved.username);
  const manual = usePresenceStore((s) => s.manual);
  const published = usePresenceStore((s) => s.published);
  const setManual = usePresenceStore((s) => s.setManual);
  const logout = useLogout();
  const openSettings = useSettingsStore((s) => s.openSettings);
  const [status, setStatus] = useState(manual.status ?? "");

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) =>
      !ref.current?.contains(event.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const choose = (show: PresenceShow) =>
    setManual({ show, ...(status.trim() ? { status: status.trim() } : {}) });
  const saveStatus = () =>
    setManual({ show: manual.show, ...(status.trim() ? { status: status.trim() } : {}) });
  const shown = published?.show ?? manual.show;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={PRESENCE_LABEL[shown]}
        className="rounded-full transition-transform hover:scale-105"
      >
        <Avatar jid={me} name={nick} show={shown} />
      </button>
      {open ? (
        <div className="absolute bottom-0 left-14 z-30 w-72 animate-pop-in rounded-2xl border border-ink-700 bg-ink-850 p-3 shadow-2xl shadow-black/50">
          <div className="mb-3 flex items-center gap-3 px-1">
            <Avatar jid={me} name={nick} show={shown} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{nick}</p>
              <p className="truncate text-xs text-ink-400">
                {PRESENCE_LABEL[shown]}
                {published?.auto ? " (automático)" : ""}
              </p>
            </div>
          </div>
          <Input
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            onBlur={saveStatus}
            onKeyDown={(e) => e.key === "Enter" && saveStatus()}
            placeholder="Mensagem de status"
            className="mb-2"
          />
          {CHOICES.map((show) => (
            <button
              key={show}
              onClick={() => choose(show)}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-ink-750",
                manual.show === show && "text-brand-200",
              )}
            >
              <PresenceDot show={show} className="size-2.5" />
              <span className="flex-1">{PRESENCE_LABEL[show]}</span>
              {manual.show === show ? <Check className="size-4" /> : null}
            </button>
          ))}
          <p className="px-3 pt-2 pb-1 text-xs text-ink-500">
            Disponível vira ausente depois de 2 minutos sem usar o computador.
          </p>
          <div className="my-2 h-px bg-ink-750" />
          <button
            onClick={() => {
              setOpen(false);
              openSettings();
            }}
            className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-ink-750"
          >
            Configurações
          </button>
          <button
            onClick={() => logout.mutate({ forget: true })}
            className="w-full rounded-xl px-3 py-2 text-left text-sm text-red-300 hover:bg-red-500/10"
          >
            Sair desta conta
          </button>
        </div>
      ) : null}
    </div>
  );
};
