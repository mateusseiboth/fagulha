import { useQuery } from "@tanstack/react-query";
import type { ExternalProvider, ProviderState } from "@core/sidecar/sidecarTypes";
import { useProviderStore } from "@stores/useProviderStore";
import { ProviderChat } from "@features/providers/ProviderChat";
import {
  ConnectingView,
  TelegramCode,
  TelegramConnect,
  TelegramPassword,
  WhatsAppConnect,
  WhatsAppQr,
} from "@features/providers/ProviderLogin";
import { loadTelegramApi } from "@features/providers/providerService";

const Unavailable = () => (
  <section className="flex flex-1 items-center justify-center px-8 text-center text-sm text-ink-500">
    WhatsApp e Telegram funcionam só no aplicativo instalado.
  </section>
);

const TelegramDisconnected = () => {
  const { data: api, isLoading } = useQuery({
    queryKey: ["telegram-api"],
    queryFn: async () => (await loadTelegramApi()) ?? null,
  });
  if (isLoading) return <ConnectingView provider="telegram" />;
  return <TelegramConnect hasApi={!!api} />;
};

/** Uma tela por estado do provider (contrato do sidecar). */
const VIEWS: Record<ExternalProvider, Record<ProviderState, () => React.ReactNode>> = {
  whatsapp: {
    disconnected: () => <WhatsAppConnect />,
    connecting: () => <ConnectingView provider="whatsapp" />,
    pairing: () => <WhatsAppQr />,
    code_required: () => <ConnectingView provider="whatsapp" />,
    password_required: () => <ConnectingView provider="whatsapp" />,
    connected: () => <ProviderChat provider="whatsapp" />,
  },
  telegram: {
    disconnected: () => <TelegramDisconnected />,
    // Sem sessão o Telegram alterna "conectando"/"desconectado" durante o login: mostrar outra tela
    // aqui desmontava o formulário e a tela piscava.
    connecting: () => <TelegramDisconnected />,
    pairing: () => <ConnectingView provider="telegram" />,
    code_required: () => <TelegramCode />,
    password_required: () => <TelegramPassword />,
    connected: () => <ProviderChat provider="telegram" />,
  },
};

const Restarting = () => (
  <div className="pointer-events-none fixed top-3 left-1/2 z-40 -translate-x-1/2 rounded-full bg-amber-500/15 px-4 py-1.5 text-xs text-amber-200 backdrop-blur">
    Reconectando o serviço de WhatsApp e Telegram
  </div>
);

export const ProviderPane = ({ provider }: { provider: ExternalProvider }) => {
  const available = useProviderStore((s) => s.available);
  const everAvailable = useProviderStore((s) => s.everAvailable);
  const state = useProviderStore((s) => s.data[provider].status.state);
  if (!everAvailable) return <Unavailable />;
  return (
    <>
      {available ? null : <Restarting />}
      {VIEWS[provider][state]()}
    </>
  );
};
