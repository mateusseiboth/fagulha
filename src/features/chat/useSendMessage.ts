/** Envio de mensagem, figurinha, efeito e mensagem em massa. */
import { useMutation } from "@tanstack/react-query";
import type { MessageContent } from "@core/dino/dinoContent";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import type { PollContent } from "@core/chat/poll";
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

/** Uma mensagem para cada destinatário; quem falhou volta para tentar de novo. */
export const useSendToMany = () =>
  useMutation({
    mutationFn: async (request: { recipients: string[]; content: MessageContent }) => {
      const result = await requireSession().sendToMany(request);
      useChatStore.getState().addMessages(result.sent);
      return result;
    },
  });

/** Liga ou desliga um emoji meu na mensagem. A lista inteira vai junto (XEP-0444). */
export const useReactToMessage = () =>
  useMutation({
    mutationFn: async ({ message, emojis }: { message: ChatMessage; emojis: string[] }) => {
      const reaction = await requireSession().sendReaction(message, emojis);
      useChatStore.getState().applyReaction(reaction);
    },
  });

export const useSendPoll = () =>
  useMutation({
    mutationFn: async (request: {
      conversationId: string;
      kind: ConversationKind;
      poll: PollContent;
    }) => {
      const message = await requireSession().sendPoll(request);
      useChatStore.getState().addMessages([message]);
      return message;
    },
  });

/** Troca o meu voto na enquete. A lista inteira das opções vai junto. */
export const useVoteInPoll = () =>
  useMutation({
    mutationFn: async ({ message, options }: { message: ChatMessage; options: string[] }) => {
      const vote = await requireSession().sendVote(message, options);
      useChatStore.getState().applyVote(vote);
    },
  });

/** Apaga a minha mensagem aqui e em quem recebeu. */
export const useRetractMessage = () =>
  useMutation({
    mutationFn: async (message: ChatMessage) => {
      const retraction = await requireSession().retractMessage(message);
      useChatStore.getState().applyRetraction(retraction);
    },
  });
