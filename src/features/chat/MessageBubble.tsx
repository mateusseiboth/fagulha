import { Lock, Reply } from "lucide-react";
import { memo } from "react";
import { formatMessageTime } from "@core/chat/preview";
import type { ChatContent } from "@core/chat/chatContent";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { Avatar } from "@components/ui/Avatar";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";
import { StickerView } from "@features/stickers/StickerView";
import { FileCard } from "@features/transfer/FileCard";
import { RichText } from "@features/chat/RichText";
import { DeliveryTicks } from "@features/chat/DeliveryTicks";
import { displayNameOf } from "@features/xmpp/storeSink";

const EVENT_LABEL = {
  attention: "chamou sua atenção",
  party: "mandou uma festa 🎉",
  space: "mandou uma viagem espacial 🚀",
} as const;

const CONTENT_VIEWS: {
  [K in ChatContent["kind"]]: (
    c: Extract<ChatContent, { kind: K }>,
    message: ChatMessage,
  ) => React.ReactNode;
} = {
  text: (c) => <RichText text={c.text} />,
  sticker: (c) => <StickerView sticker={c.sticker} />,
  event: (c) => <span className="italic opacity-80">{EVENT_LABEL[c.event]}</span>,
  file: (c, m) => <FileCard file={c} conversationId={m.conversationId} />,
};

const renderContent = (message: ChatMessage) =>
  (CONTENT_VIEWS[message.content.kind] as (c: ChatContent, m: ChatMessage) => React.ReactNode)(
    message.content,
    message,
  );

/** Figurinha e evento não ganham bolha: aparecem soltos, como no Dino. */
const BARE_KINDS = new Set<ChatContent["kind"]>(["sticker", "event"]);
const isBare = (content: ChatContent) => BARE_KINDS.has(content.kind);

const senderOf = (m: ChatMessage) =>
  m.type === "groupchat" ? (m.senderName ?? "") : displayNameOf(m.from);

export const MessageBubble = memo(
  ({ message, first, last }: { message: ChatMessage; first: boolean; last: boolean }) => {
    const setReplyTo = useChatStore((s) => s.setReplyTo);
    const focused = useUiStore((s) => s.focusMessageId === message.id);
    const outgoing = message.direction === "out";
    const sender = senderOf(message);
    const showName = first && !outgoing && message.type === "groupchat";

    return (
      <div
        className={cn(
          "group flex items-end gap-2 px-6",
          outgoing ? "flex-row-reverse" : "flex-row",
          first ? "mt-3" : "mt-0.5",
        )}
      >
        <div className="w-8 shrink-0">
          {!outgoing && last ? (
            <Avatar
              jid={message.type === "groupchat" ? message.from : message.conversationId}
              name={sender}
              size="sm"
            />
          ) : null}
        </div>

        <div
          className={cn(
            "flex max-w-[min(680px,72%)] flex-col",
            outgoing ? "items-end" : "items-start",
          )}
        >
          {showName ? (
            <span className="mb-1 ml-3 text-xs font-medium text-brand-300">{sender}</span>
          ) : null}

          <div
            className={cn(
              "relative animate-pop-in text-[14.5px] leading-relaxed transition-shadow",
              focused && "ring-2 ring-ember-400 ring-offset-2 ring-offset-ink-950",
              !isBare(message.content) && "rounded-2xl px-3.5 py-2 shadow-sm",
              !isBare(message.content) &&
                (outgoing
                  ? "bg-gradient-to-br from-brand-500 to-brand-600 text-white"
                  : "bg-ink-800 text-ink-100"),
              !isBare(message.content) && outgoing && last && "rounded-br-md",
              !isBare(message.content) && !outgoing && last && "rounded-bl-md",
            )}
          >
            {message.replyTo?.quote ? (
              <div
                className={cn(
                  "mb-1.5 rounded-lg border-l-2 px-2.5 py-1 text-xs",
                  outgoing
                    ? "border-white/60 bg-black/15 text-white/85"
                    : "border-brand-400 bg-black/20 text-ink-300",
                )}
              >
                <p className="line-clamp-3 whitespace-pre-wrap">{message.replyTo.quote}</p>
              </div>
            ) : null}
            {renderContent(message)}
          </div>

          {last ? (
            <span className="mt-1 flex items-center gap-1 px-1 text-[11px] text-ink-500">
              {message.encrypted ? (
                <Lock className="size-3 text-ember-400/80" aria-label="Cifrada" />
              ) : null}
              {formatMessageTime(message.timestamp)}
              {outgoing && message.type === "chat" ? <DeliveryTicks message={message} /> : null}
            </span>
          ) : null}
        </div>

        <button
          onClick={() => setReplyTo(message)}
          title="Responder"
          className="flex size-7 shrink-0 self-center items-center justify-center rounded-full text-ink-500 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-ink-800 hover:text-ink-100"
        >
          <Reply className="size-4" />
        </button>
      </div>
    );
  },
);
MessageBubble.displayName = "MessageBubble";
