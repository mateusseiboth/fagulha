import { useEffect } from "react";
import { useEffectsStore } from "@stores/useEffectsStore";
import { useUiStore, type Provider } from "@stores/useUiStore";
import { cn } from "@lib/cn";
import { AlertBanner } from "@features/alerts/AlertBanner";
import { ChatPane } from "@features/chat/ChatPane";
import { EffectsOverlay } from "@features/effects/EffectsOverlay";
import { MassMessageDialog } from "@features/mass/MassMessageDialog";
import { SettingsDialog } from "@features/settings/SettingsDialog";
import { MediaViewer } from "@features/viewer/MediaViewer";
import { useTaskbarBadge } from "@features/notifications/useTaskbarBadge";
import { usePresenceAutomation } from "@features/presence/usePresenceAutomation";
import { ProviderPane } from "@features/providers/ProviderPane";
import { initProviders } from "@features/providers/providerService";
import { ProviderRail } from "@features/shell/ProviderRail";
import { Sidebar } from "@features/sidebar/Sidebar";

const PROVIDER_VIEWS: Record<Provider, () => React.ReactNode> = {
  xmpp: () => (
    <>
      <Sidebar />
      <ChatPane />
    </>
  ),
  whatsapp: () => <ProviderPane provider="whatsapp" />,
  telegram: () => <ProviderPane provider="telegram" />,
};

export const AppShell = () => {
  const provider = useUiStore((s) => s.provider);
  const shaking = useEffectsStore((s) => s.current?.event === "attention");
  usePresenceAutomation();
  useTaskbarBadge();
  useEffect(() => void initProviders(), []);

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
