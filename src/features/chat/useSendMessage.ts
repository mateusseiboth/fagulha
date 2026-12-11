/** Envio de mensagem, figurinha, efeito e mensagem em massa. */
import { useMutation } from "@tanstack/react-query";
import type { MessageContent } from "@core/dino/dinoContent";
import type { ClientFamily, ConversationKind } from "@core/encryption/encryptionPolicy";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { useChatStore } from "@stores/useChatStore";
import { playEffects } from "@features/effects/playEffects";
import { getSession } from "@features/xmpp/xmppRuntime";

export class OfflineError extends Error {
  constructor() {
    super("Sem conexão. A mensagem não foi enviada.");
    this.name = new.target.name;
  }
}

const requireSession = () => {
  const session = getSession();
  if (!session) throw new OfflineError();
  return session;
};

export const useSendMessage = () =>
  useMutation({
    mutationFn: async (request: {
      conversationId: string;
      kind: ConversationKind;
      content: MessageContent;
      replyTo?: ChatMessage;
    }) => {
      const message = await requireSession().sendMessage(request);
      // Na sala o servidor devolve o eco da própria mensagem; a deduplicação pelo id junta os dois.
      useChatStore.getState().addMessages([message]);
      useChatStore.getState().setReplyTo(undefined);
      // Como no Dino: quem manda /party ou /space também vê o efeito.
      playEffects([message]);
      return message;
    },
  });

/** Troca o texto de uma mensagem minha, aqui e em quem recebeu. */
export const useEditMessage = () =>
  useMutation({
    mutationFn: async ({ message, text }: { message: ChatMessage; text: string }) => {
      const correction = await requireSession().sendMessage({
        conversationId: message.conversationId,
        kind: message.type === "groupchat" ? "group" : "direct",
        content: { kind: "text", text },
        correct: message,
      });
      useChatStore.getState().addMessages([correction]);
    },
  });

export const useSendMulticast = () =>
  useMutation({
    mutationFn: (request: {
      recipients: Array<{ jid: string; clients: ClientFamily[] }>;
      content: MessageContent;
    }) => requireSession().sendMulticast(request),
  });
