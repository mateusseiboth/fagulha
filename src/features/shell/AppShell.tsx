import { useEffectsStore } from "@stores/useEffectsStore";
import { useUiStore, type Provider } from "@stores/useUiStore";
import { cn } from "@lib/cn";
import { AlertBanner } from "@features/alerts/AlertBanner";
import { ChatPane } from "@features/chat/ChatPane";
import { EffectsOverlay } from "@features/effects/EffectsOverlay";
import { MassMessageDialog } from "@features/mass/MassMessageDialog";
import { SettingsDialog } from "@features/settings/SettingsDialog";
import { MediaViewer } from "@features/viewer/MediaViewer";
import { usePresenceAutomation } from "@features/presence/usePresenceAutomation";
import { ExternalProviderPane } from "@features/shell/ExternalProviderPane";
import { ProviderRail } from "@features/shell/ProviderRail";
import { Sidebar } from "@features/sidebar/Sidebar";

const PROVIDER_VIEWS: Record<Provider, () => React.ReactNode> = {
  xmpp: () => (
    <>
      <Sidebar />
      <ChatPane />
    </>
  ),
  whatsapp: () => <ExternalProviderPane provider="whatsapp" />,
  telegram: () => <ExternalProviderPane provider="telegram" />,
};

export const AppShell = () => {
  const provider = useUiStore((s) => s.provider);
  const shaking = useEffectsStore((s) => s.current?.event === "attention");
  usePresenceAutomation();

  return (
    <div className={cn("flex h-full", shaking && "animate-shake")}>
      <ProviderRail />
      {PROVIDER_VIEWS[provider]()}
      <AlertBanner />
      <EffectsOverlay />
      <MassMessageDialog />
      <SettingsDialog />
      <MediaViewer />
    </div>
  );
};
