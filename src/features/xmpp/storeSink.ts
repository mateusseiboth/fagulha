/**
 * Liga a sessão às stores e aos efeitos colaterais de quem recebe: notificação, efeito visual e
 * `/attention` trazendo a janela para frente (mesmo minimizada, como no Dino).
 */
import { playEffects } from "@features/effects/playEffects";
import { notifyMessage } from "@features/notifications/notifyMessage";
import { previewOf } from "@core/chat/preview";
import { bareJid, localOf } from "@core/xmpp/jid";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import type { SessionSink } from "@core/xmpp/xmppSession";
import { platform } from "@lib/platform";
import { useChatStore } from "@stores/useChatStore";
import {
  onFileFailed,
  onFileMethod,
  onFileOffer,
  onFileProgress,
  onFileReceived,
  onFileResume,
  onFileSaved,
} from "@features/transfer/fileActions";
import { onPhotoHash, prefetchAvatars } from "@features/avatars/avatarService";
import { answerVacation } from "@features/settings/vacationResponder";

export const displayNameOf = (jid: string) => {
  const bare = bareJid(jid);
  return useChatStore.getState().roster.find((c) => c.jid === bare)?.name ?? localOf(bare);
};

export const senderLabel = (m: ChatMessage) =>
  m.type === "groupchat"
    ? `${m.senderName ?? ""} em ${localOf(m.conversationId)}`
    : displayNameOf(m.from);

/**
 * Recebidas e cópias (carbons) do meu outro aparelho. O que envio daqui já rodou no envio (e o eco
 * da sala voltaria a rodar).
 */
const reactToEvents = (messages: ChatMessage[]) =>
  playEffects(messages.filter((m) => m.direction === "in" || m.carbon));

/** Mensagem que chegou agora (não histórico). Mais de 2 min de atraso é entrega offline: não notifica um por um. */
const FRESH_MS = 2 * 60_000;

const notifyIncoming = async (messages: ChatMessage[]) => {
  const fresh = messages.filter((m) => m.direction === "in" && Date.now() - m.timestamp < FRESH_MS);
  if (fresh.length === 0) return;
  const focused = await platform.isFocused();
  const activeId = useChatStore.getState().activeId;
  fresh
    .filter((m) => !focused || m.conversationId !== activeId)
    .forEach(
      (m) =>
        void notifyMessage({
          sender: senderLabel(m),
          preview: previewOf(m.content),
          target: {
            provider: "xmpp",
            id: m.conversationId,
            kind: m.type === "groupchat" ? "group" : "direct",
          },
        }),
    );
};

export const createStoreSink = (): SessionSink => {
  const chat = () => useChatStore.getState();
  return {
    onMessages: (messages) => {
      chat().addMessages(messages);
      // Mensagem chegou: o "digitando" daquele contato acabou (nem todo cliente manda "paused").
      messages
        .filter((m) => m.direction === "in" && !m.carbon)
        .forEach((m) => chat().setChatState(m.conversationId, "active"));
      // Edição só troca o texto na conversa: não avisa, não repete efeito nem resposta de férias.
      const fresh = messages.filter((m) => !m.replaces);
      reactToEvents(fresh);
      answerVacation(fresh);
      void notifyIncoming(fresh);
    },
    onAlert: (alert) => {
      chat().pushAlert(alert);
      void platform.notify(alert.subject ?? "Alerta", alert.text);
    },
    onChatState: (from, state) => chat().setChatState(from, state),
    onMarker: (marker) => chat().applyIncomingMarker(marker),
    onReaction: (reaction) => chat().applyReaction(reaction),
    onRetraction: (retraction) => chat().applyRetraction(retraction),
    onVote: (vote) => chat().applyVote(vote),
    onPresence: (presence) => {
      chat().applyPresence(presence);
      if (presence.kind === "presence") void onPhotoHash(presence.jid, presence.photoHash);
    },
    onRoster: (roster) => {
      chat().setRoster(roster);
      void prefetchAvatars(roster.map((c) => c.jid));
    },
    onBookmarks: (bookmarks) => chat().setBookmarks(bookmarks),
    onFileOffer,
    onFileProgress,
    onFileReceived: (sid, bytes) => void onFileReceived(sid, bytes),
    onFileSaved: (sid, path) => void onFileSaved(sid, path),
    onFileFailed,
    onFileMethod,
    onFileResume,
    onTransferLog: (line) => void platform.writeLog("ARQUIVO", line).catch(() => undefined),
    onDeliveryError: (id, from, condition) =>
      console.warn("[XMPP] entrega recusada", { id, from, condition }),
  };
};
