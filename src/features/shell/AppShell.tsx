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
import { ContactCard } from "@features/contacts/ContactCard";
import { useReminders } from "@features/saved/useReminders";
import { useScheduledSender } from "@features/chat/scheduledSender";
import { GlobalSearch } from "@features/search/GlobalSearch";
import { useLocalHistory } from "@features/history/localHistory";
import { useMessageIndexer } from "@features/search/messageIndexer";
import { useGlobalSearchShortcut } from "@features/search/useGlobalSearchShortcut";
import { useAutostartDefault } from "@features/settings/useAutostart";
import { QuickSwitcher } from "@features/switcher/QuickSwitcher";
import { UpdateBanner } from "@features/update/UpdateBanner";
import { useSwitcherShortcut } from "@features/switcher/useSwitcherShortcut";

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
  useReminders();
  useScheduledSender();
  useLocalHistory();
  useMessageIndexer();
  useGlobalSearchShortcut();
  useSwitcherShortcut();
  useAutostartDefault();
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
      <ContactCard />
      <QuickSwitcher />
      <GlobalSearch />
      <UpdateBanner />
    </div>
  );
};
