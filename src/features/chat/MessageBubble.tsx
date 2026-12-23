import { Ban, Check, Forward, History, Lock, Megaphone, Pencil, Reply } from "lucide-react";
import { memo, useState } from "react";
import { formatMessageTime } from "@core/chat/preview";
import type { ChatContent } from "@core/chat/chatContent";
import { claimEntrance } from "@core/chat/entrance";
import { isForwardable } from "@core/chat/forward";
import { isEditable, isEdited } from "@core/chat/messageEdit";
import { isRetracted } from "@core/chat/messageReactions";
import { hideSpoilers } from "@core/chat/markdown";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { Avatar } from "@components/ui/Avatar";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useForwardStore, useSelecting } from "@stores/useForwardStore";
import { useUiStore } from "@stores/useUiStore";
import { StickerView } from "@features/stickers/StickerView";
import { FileCard } from "@features/transfer/FileCard";
import { EditBox } from "@features/chat/EditBox";
import { useEditMessage } from "@features/chat/useSendMessage";
import { RichText } from "@features/chat/RichText";
import { LinkPreviewCard } from "@features/chat/LinkPreviewCard";
import { DeliveryTicks } from "@features/chat/DeliveryTicks";
import { MessageMenu } from "@features/chat/MessageMenu";
import { ReactionBar } from "@features/chat/ReactionBar";
import { displayNameOf } from "@features/xmpp/storeSink";
import { jumpToMessage } from "@features/chat/openMessage";
import { PollCard } from "@features/chat/PollCard";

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
  text: (c) => (
    <>
      <RichText text={c.text} flavor="markdown" />
      <LinkPreviewCard text={c.text} />
    </>
  ),
  sticker: (c) => <StickerView sticker={c.sticker} />,
  event: (c) => <span className="italic opacity-80">{EVENT_LABEL[c.event]}</span>,
  file: (c, m) => <FileCard file={c} conversationId={m.conversationId} />,
  poll: (c, m) => <PollCard poll={c} message={m} />,
};

const renderContent = (message: ChatMessage) =>
  (CONTENT_VIEWS[message.content.kind] as (c: ChatContent, m: ChatMessage) => React.ReactNode)(
    message.content,
    message,
  );

/** Figurinha e evento não ganham bolha: aparecem soltos, como no Dino. */
const BARE_KINDS = new Set<ChatContent["kind"]>(["sticker", "event"]);
const isBare = (content: ChatContent) => BARE_KINDS.has(content.kind);

/** "Encaminhada · de Fulano" em cima do conteúdo. */
const ForwardedLabel = ({ name, outgoing }: { name: string; outgoing: boolean }) => (
  <p
    className={cn(
      "mb-1 flex items-center gap-1 text-[11.5px] italic",
      outgoing ? "text-white/75" : "text-ink-400",
    )}
  >
    <Forward className="size-3" />
    Encaminhada · de {name}
  </p>
);

/** "Mensagem em massa" em cima do conteúdo: a mesma mensagem foi para várias pessoas. */
const MassLabel = ({ outgoing }: { outgoing: boolean }) => (
  <p
    className={cn(
      "mb-1 flex items-center gap-1 text-[11.5px] font-medium",
      outgoing ? "text-white/80" : "text-ember-400",
    )}
  >
    <Megaphone className="size-3" />
    Mensagem em massa
  </p>
);

/** Marca de seleção no lugar dos botões de ação, quando escolhendo o que encaminhar. */
const SelectMark = ({ checked, enabled }: { checked: boolean; enabled: boolean }) => (
  <span
    className={cn(
      "flex size-5 shrink-0 self-center items-center justify-center rounded-full border",
      checked ? "border-brand-500 bg-brand-500 text-white" : "border-ink-600",
      !enabled && "opacity-30",
    )}
  >
    {checked ? <Check className="size-3" /> : null}
  </span>
);

const ACTION_BUTTON =
  "flex size-7 shrink-0 self-center items-center justify-center rounded-full text-ink-500 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-ink-800 hover:text-ink-100";

const EditMessage = ({ message, onClose }: { message: ChatMessage; onClose: () => void }) => {
  const { mutateAsync } = useEditMessage();
  if (message.content.kind !== "text") return null;
  return (
    <EditBox
      initial={message.content.text}
      onSave={(text) => mutateAsync({ message, text })}
      onClose={onClose}
    />
  );
};

const RetractedNote = () => (
  <span className="flex items-center gap-1.5 italic opacity-70">
    <Ban className="size-3.5" />
    Mensagem apagada
  </span>
);

/** Clique na citação: a lista vai até a original (busca o histórico se preciso) e destaca. */
const jumpToQuoted = (message: ChatMessage) =>
  message.replyTo && jumpToMessage(message.conversationId, message.replyTo.id);

const senderOf = (m: ChatMessage) =>
  m.type === "groupchat" ? (m.senderName ?? "") : displayNameOf(m.from);

export const MessageBubble = memo(
  ({ message, first, last }: { message: ChatMessage; first: boolean; last: boolean }) => {
    const setReplyTo = useChatStore((s) => s.setReplyTo);
    const focused = useUiStore(
      (s) => !!s.focusMessageId && [message.id, message.serverId].includes(s.focusMessageId),
    );
    const [entering] = useState(() => claimEntrance(message));
    const [editing, setEditing] = useState(false);
    const retracted = useChatStore((s) => isRetracted(s.retractions, message));
    const bare = isBare(message.content) && !retracted;
    const edited = isEdited(message);
    const outgoing = message.direction === "out";
    const sender = senderOf(message);
    const showName = first && !outgoing && message.type === "groupchat";
    const selecting = useSelecting(message.conversationId);
    const checked = useForwardStore((s) => selecting && s.selected.includes(message.id));
    const forwardable = isForwardable(message) && !retracted;
    const selectable = !retracted;
    const startForward = () => useForwardStore.getState().start(message.conversationId, message.id);
    const toggle = () => selectable && useForwardStore.getState().toggle(message.id);

    return (
      <div
        onClick={selecting ? toggle : undefined}
        className={cn(
          "group flex items-end gap-2 px-6",
          outgoing ? "flex-row-reverse" : "flex-row",
          first ? "mt-3" : "mt-0.5",
          selecting && selectable && "cursor-pointer",
          checked && "bg-brand-500/5",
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
              "relative min-w-0 max-w-full break-all text-[14.5px] leading-relaxed transition-shadow",
              entering && "animate-pop-in",
              focused && "ring-2 ring-ember-400 ring-offset-2 ring-offset-ink-950",
              !bare && "rounded-2xl px-3.5 py-2 shadow-sm",
              !bare &&
                (outgoing
                  ? "scheme-dark bg-gradient-to-br from-brand-500 to-brand-600 text-white"
                  : "bg-ink-800 text-ink-100"),
              !bare && outgoing && last && "rounded-br-md",
              !bare && !outgoing && last && "rounded-bl-md",
            )}
          >
            {message.replyTo?.quote && !retracted ? (
              <button
                type="button"
                title="Ir para a mensagem"
                onClick={(event) => {
                  event.stopPropagation();
                  jumpToQuoted(message);
                }}
                className={cn(
                  "mb-1.5 block w-full cursor-pointer rounded-lg border-l-2 px-2.5 py-1 text-left text-xs hover:brightness-110",
                  outgoing
                    ? "border-white/60 bg-well text-white/85"
                    : "border-brand-400 bg-well text-ink-300",
                )}
              >
                <p className="line-clamp-3 whitespace-pre-wrap">
                  {hideSpoilers(message.replyTo.quote)}
                </p>
              </button>
            ) : null}
            {message.forwardedFrom && !retracted ? (
              <ForwardedLabel name={message.forwardedFrom.name} outgoing={outgoing && !bare} />
            ) : null}
            {message.mass && !retracted ? <MassLabel outgoing={outgoing && !bare} /> : null}
            {retracted ? <RetractedNote /> : null}
            {!retracted && editing ? (
              <EditMessage message={message} onClose={() => setEditing(false)} />
            ) : null}
            {!retracted && !editing ? renderContent(message) : null}
          </div>

          {retracted ? null : <ReactionBar message={message} outgoing={outgoing} />}

          {last || edited ? (
            <span className="mt-1 flex items-center gap-1 px-1 text-[11px] text-ink-500">
              {message.encrypted ? (
                <Lock className="size-3 text-ember-400/80" aria-label="Cifrada" />
              ) : null}
              {message.importedFrom ? (
                <History className="size-3" aria-label="Importada do Spark" />
              ) : null}
              {message.importedFrom ? "Spark · " : ""}
              {edited ? "editada · " : ""}
              {formatMessageTime(message.timestamp)}
              {outgoing && message.type === "chat" ? <DeliveryTicks message={message} /> : null}
            </span>
          ) : null}
        </div>

        {selecting ? <SelectMark checked={checked} enabled={selectable} /> : null}
        {!selecting && !retracted ? (
          <>
            <button onClick={() => setReplyTo(message)} title="Responder" className={ACTION_BUTTON}>
              <Reply className="size-4" />
            </button>
            {forwardable ? (
              <button onClick={startForward} title="Encaminhar" className={ACTION_BUTTON}>
                <Forward className="size-4" />
              </button>
            ) : null}
            {isEditable(message) ? (
              <button onClick={() => setEditing(true)} title="Editar" className={ACTION_BUTTON}>
                <Pencil className="size-4" />
              </button>
            ) : null}
            <MessageMenu message={message} />
          </>
        ) : null}
      </div>
    );
  },
);
MessageBubble.displayName = "MessageBubble";
