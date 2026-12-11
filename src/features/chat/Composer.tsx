import { Code2, Loader2, SendHorizontal, Smile, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { previewOf } from "@core/chat/preview";
import type { DinoEvent, MessageContent } from "@core/dino/dinoContent";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { chooseStickerTransport, maxInlineStickerBytes } from "@core/stickers/stickerPolicy";
import { IconButton } from "@components/ui/Button";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { StickerPicker } from "@features/stickers/StickerPicker";
import type { StoredSticker } from "@features/stickers/stickerLibrary";
import { useEffectiveEncryption } from "@features/chat/useEffectiveEncryption";
import { useSendMessage } from "@features/chat/useSendMessage";
import { displayNameOf } from "@features/xmpp/storeSink";
import { getSession } from "@features/xmpp/xmppRuntime";

/** Os mesmos comandos do Dino custom. */
const EVENT_COMMANDS: Record<string, DinoEvent> = {
  "/attention": "attention",
  "/party": "party",
  "/space": "space",
};

const EFFECTS: Array<{ event: DinoEvent; label: string }> = [
  { event: "attention", label: "Chamar atenção" },
  { event: "party", label: "Festa" },
  { event: "space", label: "Viagem espacial" },
];

const TYPING_PAUSE_MS = 4000;

const useTypingNotifier = (conversationId: string, kind: ConversationKind) => {
  const pauseTimer = useRef<number | undefined>(undefined);
  const composing = useRef(false);

  const notify = () => {
    const session = getSession();
    if (!session) return;
    if (!composing.current) void session.sendChatState(conversationId, "composing", kind);
    composing.current = true;
    window.clearTimeout(pauseTimer.current);
    pauseTimer.current = window.setTimeout(() => {
      composing.current = false;
      void getSession()?.sendChatState(conversationId, "paused", kind);
    }, TYPING_PAUSE_MS);
  };

  const reset = () => {
    window.clearTimeout(pauseTimer.current);
    composing.current = false;
  };

  return { notify, reset };
};

export const Composer = ({
  conversationId,
  kind,
}: {
  conversationId: string;
  kind: ConversationKind;
}) => {
  const [text, setText] = useState("");
  const [panel, setPanel] = useState<"stickers" | "effects" | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const replyTo = useChatStore((s) => s.replyTo);
  const setReplyTo = useChatStore((s) => s.setReplyTo);
  const send = useSendMessage();
  const typing = useTypingNotifier(conversationId, kind);
  const { encrypted } = useEffectiveEncryption(conversationId, kind);

  // Trocar de conversa remonta o Composer (key no ChatPane): texto e painel começam limpos.
  useEffect(() => textareaRef.current?.focus(), []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const sendContent = (content: MessageContent) => {
    setNotice(undefined);
    send.mutate(
      { conversationId, kind, content, ...(replyTo ? { replyTo } : {}) },
      { onError: (error) => setNotice(error.message) },
    );
  };

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const event = EVENT_COMMANDS[trimmed.toLowerCase()];
    sendContent(
      event ? { kind: "event", event } : { kind: "text", text: text.replace(/\s+$/, "") },
    );
    setText("");
    typing.reset();
  };

  const sendSticker = (sticker: StoredSticker) => {
    setPanel(undefined);
    if (chooseStickerTransport({ size: sticker.size, encrypt: encrypted }) !== "inline") {
      const limitKb = Math.floor(maxInlineStickerBytes({ encrypt: encrypted }) / 1024);
      setNotice(`Esta figurinha passa de ${limitKb} KB. Use uma imagem menor.`);
      return;
    }
    sendContent({
      kind: "sticker",
      sticker: { source: "inline", mime: sticker.mime, data: sticker.data },
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const insertCodeBlock = () => {
    setText((t) => `${t}${t && !t.endsWith("\n") ? "\n" : ""}\`\`\`\n\n\`\`\``);
    textareaRef.current?.focus();
  };

  return (
    <div className="shrink-0 px-6 pt-2 pb-5">
      {replyTo ? (
        <div className="mb-2 flex animate-fade-in items-center gap-3 rounded-2xl border border-ink-750 bg-ink-850 px-4 py-2">
          <div className="min-w-0 flex-1 border-l-2 border-brand-400 pl-3">
            <p className="text-xs font-medium text-brand-300">
              Respondendo {replyTo.direction === "out" ? "a você" : displayNameOf(replyTo.from)}
            </p>
            <p className="truncate text-xs text-ink-400">{previewOf(replyTo.content)}</p>
          </div>
          <IconButton onClick={() => setReplyTo(undefined)} aria-label="Cancelar resposta">
            <X className="size-4" />
          </IconButton>
        </div>
      ) : null}

      {notice ? (
        <p className="mb-2 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-300">{notice}</p>
      ) : null}

      <div className="relative flex items-end gap-1 rounded-3xl border border-ink-750 bg-ink-850 p-1.5 shadow-lg shadow-black/20 focus-within:border-brand-500/60">
        <div className="relative">
          <IconButton
            active={panel === "stickers"}
            onClick={() => setPanel((p) => (p === "stickers" ? undefined : "stickers"))}
            title="Figurinhas"
          >
            <Smile className="size-5" />
          </IconButton>
          {panel === "stickers" ? (
            <div className="absolute bottom-12 left-0 z-30">
              <StickerPicker onPick={sendSticker} />
            </div>
          ) : null}
        </div>
        <div className="relative">
          <IconButton
            active={panel === "effects"}
            onClick={() => setPanel((p) => (p === "effects" ? undefined : "effects"))}
            title="Efeitos"
          >
            <Sparkles className="size-5" />
          </IconButton>
          {panel === "effects" ? (
            <div className="absolute bottom-12 left-0 z-30 w-48 animate-pop-in rounded-2xl border border-ink-700 bg-ink-850 p-1.5 shadow-2xl">
              {EFFECTS.map((e) => (
                <button
                  key={e.event}
                  onClick={() => {
                    setPanel(undefined);
                    sendContent({ kind: "event", event: e.event });
                  }}
                  className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-ink-750"
                >
                  {e.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <IconButton onClick={insertCodeBlock} title="Bloco de código">
          <Code2 className="size-5" />
        </IconButton>

        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            typing.notify();
          }}
          onKeyDown={onKeyDown}
          placeholder={encrypted ? "Mensagem cifrada" : "Mensagem"}
          className="selectable max-h-60 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[14.5px] leading-relaxed text-ink-100 placeholder:text-ink-500 outline-none"
        />

        <button
          onClick={submit}
          disabled={!text.trim() || send.isPending}
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-2xl transition-all",
            text.trim()
              ? "bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-lg shadow-brand-900/40 hover:scale-105"
              : "bg-ink-800 text-ink-600",
          )}
          aria-label="Enviar"
        >
          {send.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <SendHorizontal className="size-4" />
          )}
        </button>
      </div>
      <p className="mt-1.5 px-3 text-[11px] text-ink-600">
        Enter envia · Shift+Enter quebra linha · /attention chama atenção
      </p>
    </div>
  );
};
