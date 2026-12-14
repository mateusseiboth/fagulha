import { useMemo } from "react";
import {
  ME,
  summarizeReactions,
  toggleEmoji,
  type ReactionSummary,
} from "@core/chat/messageReactions";
import { resourceOf } from "@core/xmpp/jid";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useReactToMessage } from "@features/chat/useSendMessage";
import { displayNameOf } from "@features/xmpp/storeSink";

const NO_REACTIONS = {};

const nameOf = (actor: string, conversationId: string) => {
  if (actor === ME) return "Você";
  if (actor === "peer") return displayNameOf(conversationId);
  return resourceOf(actor) || actor;
};

const titleOf = (reaction: ReactionSummary, conversationId: string) =>
  reaction.actors.map((actor) => nameOf(actor, conversationId)).join(", ");

/** Emojis embaixo da mensagem, com a contagem. Clicar liga ou desliga o meu. */
export const ReactionBar = ({ message, outgoing }: { message: ChatMessage; outgoing: boolean }) => {
  const byMessage = useChatStore((s) => s.reactions[message.conversationId] ?? NO_REACTIONS);
  const summary = useMemo(
    () => summarizeReactions({ [message.conversationId]: byMessage }, message),
    [byMessage, message],
  );
  const react = useReactToMessage();
  if (summary.length === 0) return null;

  const mine = summary.filter((r) => r.mine).map((r) => r.emoji);
  return (
    <div className={cn("mt-1 flex flex-wrap gap-1", outgoing ? "justify-end" : "justify-start")}>
      {summary.map((reaction) => (
        <button
          key={reaction.emoji}
          title={titleOf(reaction, message.conversationId)}
          onClick={() => react.mutate({ message, emojis: toggleEmoji(mine, reaction.emoji) })}
          className={cn(
            "flex h-6 items-center gap-1 rounded-full border px-2 text-xs transition-colors",
            reaction.mine
              ? "border-brand-500/60 bg-brand-500/15 text-brand-200"
              : "border-ink-700 bg-ink-850 text-ink-300 hover:bg-ink-800",
          )}
        >
          <span className="text-sm leading-none">{reaction.emoji}</span>
          {reaction.count > 1 ? <span>{reaction.count}</span> : null}
        </button>
      ))}
    </div>
  );
};
