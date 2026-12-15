/**
 * Envia as mensagens agendadas que venceram. App fechado na hora marcada: sai quando ele abrir e
 * conectar. Envio que falha volta para a fila e tenta na próxima volta.
 */
import { useEffect } from "react";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { useScheduledStore, type ScheduledMessage } from "@stores/useScheduledStore";
import { playEffects } from "@features/effects/playEffects";
import { getSession } from "@features/xmpp/xmppRuntime";

const CHECK_MS = 15_000;
/** Logo depois de conectar as salas ainda estão entrando: mensagem para sala se perderia. */
const SETTLE_MS = 20_000;

/** A conta que está usando o app agora. */
export const currentAccount = () => {
  const { username, domain } = useAccountStore.getState().saved;
  return `${username}@${domain}`;
};

const send = async ({ conversationId, kind, content, replyTo }: ScheduledMessage) => {
  const session = getSession();
  if (!session) throw new Error("Sem conexão.");
  const message = await session.sendMessage({
    conversationId,
    kind,
    content,
    ...(replyTo ? { replyTo } : {}),
  });
  useChatStore.getState().addMessages([message]);
  playEffects([message]);
};

const sendOrRestore = (item: ScheduledMessage) =>
  send(item).catch(() => useScheduledStore.getState().restore(item));

/** "Enviar agora" na faixa das agendadas. */
export const sendScheduledNow = (id: string) => {
  const item = useScheduledStore.getState().take(id);
  if (item) void sendOrRestore(item);
};

export const useScheduledSender = () =>
  useEffect(() => {
    let onlineSince: number | undefined;
    const tick = () => {
      const now = Date.now();
      const online = useAccountStore.getState().status === "online" && !!getSession();
      onlineSince = online ? (onlineSince ?? now) : undefined;
      if (onlineSince === undefined || now - onlineSince < SETTLE_MS) return;
      useScheduledStore.getState().takeDue(currentAccount(), now).forEach(sendOrRestore);
    };
    tick();
    const timer = window.setInterval(tick, CHECK_MS);
    return () => window.clearInterval(timer);
  }, []);
