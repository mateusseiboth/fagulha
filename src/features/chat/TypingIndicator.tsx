import { useChatStore } from "@stores/useChatStore";
import { Avatar } from "@components/ui/Avatar";
import { useConversationTitle } from "@features/sidebar/useConversationTitle";

/** Balão "digitando" no fim da conversa, com os três pontos animados. */
export const TypingIndicator = ({ conversationId }: { conversationId: string }) => {
  const typing = useChatStore((s) => s.chatStates[conversationId] === "composing");
  const name = useConversationTitle(conversationId);
  if (!typing) return null;

  return (
    <div className="flex animate-fade-in items-end gap-2 px-6 pt-3 pb-1">
      <Avatar jid={conversationId} name={name} size="sm" />
      <div
        className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-ink-800 px-4 py-3"
        aria-label={`${name} está digitando`}
      >
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-2 animate-bounce rounded-full bg-ink-400"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </div>
      <span className="pb-1 text-xs text-ink-500">digitando</span>
    </div>
  );
};
