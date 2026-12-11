import { Megaphone, MessageCircle, Send, Settings, Smartphone } from "lucide-react";
import { Logo } from "@components/ui/Logo";
import { cn } from "@lib/cn";
import { totalUnread } from "@core/sidecar/providerReducer";
import { useChatStore } from "@stores/useChatStore";
import { useProviderStore } from "@stores/useProviderStore";
import { useSettingsStore } from "@stores/useSettingsStore";
import { useUiStore, type Provider } from "@stores/useUiStore";
import { PresenceMenu } from "@features/presence/PresenceMenu";

const PROVIDERS: Array<{ id: Provider; label: string; icon: typeof MessageCircle }> = [
  { id: "xmpp", label: "Fagulha", icon: MessageCircle },
  { id: "whatsapp", label: "WhatsApp", icon: Smartphone },
  { id: "telegram", label: "Telegram", icon: Send },
];

const UnreadBadge = ({ provider }: { provider: Provider }) => {
  const xmpp = useChatStore((s) =>
    Object.values(s.conversations).reduce((sum, c) => sum + c.unread, 0),
  );
  const whatsapp = useProviderStore((s) => totalUnread(s.data.whatsapp));
  const telegram = useProviderStore((s) => totalUnread(s.data.telegram));
  const count = { xmpp, whatsapp, telegram }[provider];
  if (count === 0) return null;
  return (
    <span className="absolute -top-1 -right-1 min-w-5 rounded-full bg-brand-500 px-1 text-center text-[10px] leading-5 font-bold text-white ring-2 ring-ink-950">
      {count > 99 ? "99+" : count}
    </span>
  );
};

export const ProviderRail = () => {
  const provider = useUiStore((s) => s.provider);
  const setProvider = useUiStore((s) => s.setProvider);
  const openMassMessage = useUiStore((s) => s.openMassMessage);
  const openSettings = useSettingsStore((s) => s.openSettings);

  return (
    <nav className="flex w-[68px] shrink-0 flex-col items-center gap-2 border-r border-ink-800 bg-ink-950 py-4">
      <Logo className="mb-3 size-10" />
      {PROVIDERS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          title={label}
          onClick={() => setProvider(id)}
          className={cn(
            "group relative flex size-11 items-center justify-center rounded-2xl text-ink-400 transition-all hover:bg-ink-800 hover:text-ink-100",
            provider === id &&
              "bg-gradient-to-br from-brand-500 to-ember-500 text-white shadow-lg shadow-brand-900/40 hover:from-brand-400 hover:to-ember-400 hover:text-white",
          )}
        >
          <Icon className="size-5" />
          <UnreadBadge provider={id} />
          <span
            className={cn(
              "absolute -left-2.5 h-0 w-1 rounded-r-full bg-brand-400 transition-all",
              provider === id && "h-6",
            )}
          />
        </button>
      ))}
      <div className="my-2 h-px w-8 bg-ink-800" />
      <button
        title="Mensagem em massa"
        onClick={openMassMessage}
        className="flex size-11 items-center justify-center rounded-2xl text-ink-400 transition-colors hover:bg-ink-800 hover:text-ember-400"
      >
        <Megaphone className="size-5" />
      </button>
      <div className="mt-auto flex flex-col items-center gap-3">
        <button
          title="Configurações"
          onClick={openSettings}
          className="flex size-11 items-center justify-center rounded-2xl text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-100"
        >
          <Settings className="size-5" />
        </button>
        <PresenceMenu />
      </div>
    </nav>
  );
};
