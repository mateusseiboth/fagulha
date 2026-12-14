/**
 * Publica a presença: escolha manual + ociosidade do SISTEMA (lado Rust), consultada a cada 10 s.
 * Só republica quando o resultado muda, para não inundar os contatos de presença repetida.
 * Vale também para o WhatsApp e o Telegram, mesmo com o XMPP desconectado.
 */
import { useEffect } from "react";
import {
  isAvailableOnProviders,
  resolvePresence,
  type ResolvedPresence,
} from "@core/presence/presencePolicy";
import { platform } from "@lib/platform";
import { useAccountStore } from "@stores/useAccountStore";
import { usePresenceStore } from "@stores/usePresenceStore";
import { useSettingsStore } from "@stores/useSettingsStore";
import { getSession } from "@features/xmpp/xmppRuntime";
import { setProviderAvailability } from "@features/providers/providerService";

const POLL_MS = 10_000;

const isSamePresence = (a: ResolvedPresence | undefined, b: ResolvedPresence) =>
  !!a && a.show === b.show && a.status === b.status && a.auto === b.auto;

const resolveCurrentPresence = async () =>
  resolvePresence({
    manual: usePresenceStore.getState().manual,
    idleSeconds: (await platform.getIdleSeconds()) ?? 0,
    now: Date.now(),
    awayAfterSeconds: useSettingsStore.getState().awayAfterSeconds,
  });

const publishToXmpp = async (next: ResolvedPresence) => {
  const session = getSession();
  if (!session || useAccountStore.getState().status !== "online") return;
  const store = usePresenceStore.getState();
  if (isSamePresence(store.published, next)) return;
  store.setPublished(next);
  await session.publishPresence(next);
};

export const publishCurrentPresence = async () => {
  const next = await resolveCurrentPresence();
  await Promise.all([setProviderAvailability(isAvailableOnProviders(next)), publishToXmpp(next)]);
};

export const usePresenceAutomation = () => {
  const status = useAccountStore((s) => s.status);
  const manual = usePresenceStore((s) => s.manual);
  // Mudar o tempo nas configurações vale na hora, sem esperar a próxima consulta.
  const awayAfterSeconds = useSettingsStore((s) => s.awayAfterSeconds);

  // Roda com o XMPP fora também: o WhatsApp e o Telegram seguem a mesma presença.
  useEffect(() => {
    void publishCurrentPresence();
    const timer = window.setInterval(() => void publishCurrentPresence(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [status, manual, awayAfterSeconds]);
};
