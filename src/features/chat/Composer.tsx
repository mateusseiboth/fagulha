import { Clock, Code2, Loader2, Paperclip, SendHorizontal, Smile, Sparkles, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { useDismiss } from "@hooks/useDismiss";
import { previewOf } from "@core/chat/preview";
import type { DinoEvent, MessageContent, StickerRef } from "@core/dino/dinoContent";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import {
  chooseStickerTransport,
  MAX_STICKER_BYTES,
  type StickerTransport,
} from "@core/stickers/stickerPolicy";
import { IconButton } from "@components/ui/Button";
import { cn } from "@lib/cn";
import { platform } from "@lib/platform";
import { useChatStore } from "@stores/useChatStore";
import { useAttachments, useComposerStore } from "@stores/useComposerStore";
import { currentAccount } from "@stores/useAccountStore";
import { useDraft } from "@stores/useDraftStore";
import { useScheduledStore, type ScheduledMessage } from "@stores/useScheduledStore";
import { ExpressionPicker } from "@features/emoji/ExpressionPicker";
import { AttachmentTray } from "@features/chat/AttachmentTray";
import type { StoredSticker } from "@features/stickers/stickerLibrary";
import { primeStickerCache } from "@features/stickers/usePubsubSticker";
import { sendFiles } from "@features/transfer/fileActions";
import { useEffectiveEncryption } from "@features/chat/useEffectiveEncryption";
import { useSendMessage } from "@features/chat/useSendMessage";
import { SpellTextarea } from "@features/spelling/SpellTextarea";
import { SlashMenu } from "@features/chat/SlashMenu";
import { SchedulePanel } from "@features/chat/SchedulePanel";
import { PollButton } from "@features/chat/PollButton";
import { ScheduledBar } from "@features/chat/ScheduledBar";
import { useSlashMenu } from "@features/chat/useSlashMenu";
import { displayNameOf } from "@features/xmpp/storeSink";
import { getSession } from "@features/xmpp/xmppRuntime";

/** Os mesmos comandos do Dino custom. */
const EVENT_COMMANDS: Record<string, DinoEvent> = {
  "/attention": "attention",
  "/party": "party",
  "/space": "space",
};

/** "/party" sozinho vira o efeito; o resto é texto (sem os espaços do fim). */
const contentOf = (text: string): MessageContent => {
  const event = EVENT_COMMANDS[text.trim().toLowerCase()];
  return event ? { kind: "event", event } : { kind: "text", text: text.replace(/\s+$/, "") };
};

/** Agendada que volta para o campo de texto. Figurinha não é agendável: nada a devolver. */
const TEXT_OF_CONTENT: {
  [K in MessageContent["kind"]]: (content: Extract<MessageContent, { kind: K }>) => string;
} = {
  text: (content) => content.text,
  event: (content) => `/${content.event}`,
  sticker: () => "",
};

const textOfContent = (content: MessageContent) =>
  (TEXT_OF_CONTENT[content.kind] as (c: MessageContent) => string)(content);

const EFFECTS: Array<{ event: DinoEvent; label: string }> = [
  { event: "attention", label: "Chamar atenção" },
  { event: "party", label: "Festa" },
  { event: "space", label: "Viagem espacial" },
];

const TYPING_PAUSE_MS = 4000;

/**
 * Como cada figurinha vai: inline até caber no histórico do servidor (~25 KB com cadeado); acima,
 * pedaços no PubSub do servidor e a mensagem leva só a referência (`dinosticker:v2`).
 */
const STICKER_REFS: Record<StickerTransport, (sticker: StoredSticker) => Promise<StickerRef>> = {
  inline: async ({ mime, data }) => ({ source: "inline", mime, data }),
  pubsub: async ({ mime, data }) => {
    const session = getSession();
    if (!session) throw new Error("Sem conexão. Tente de novo em instantes.");
    return session.stickers.publish({ mime, data }).catch(() => {
      throw new Error("Não foi possível enviar a figurinha. Tente de novo.");
    });
  },
  too_large: async () => {
    throw new Error(
      `Esta figurinha passa de ${MAX_STICKER_BYTES / 1024 / 1024} MB. Use uma imagem menor.`,
    );
  },
};

type Panel = "expressions" | "effects" | "schedule" | undefined;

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
  const [text, setText] = useDraft(conversationId);
  const [panel, setPanel] = useState<Panel>();
  const [notice, setNotice] = useState<string | undefined>();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const replyTo = useChatStore((s) => s.replyTo);
  const setReplyTo = useChatStore((s) => s.setReplyTo);
  const attachments = useAttachments(conversationId);
  const addAttachments = useComposerStore((s) => s.addAttachments);
  const clearAttachments = useComposerStore((s) => s.clearAttachments);
  const send = useSendMessage();
  const typing = useTypingNotifier(conversationId, kind);
  const { encrypted } = useEffectiveEncryption(conversationId, kind);
  const queryClient = useQueryClient();
  const slashMenu = useSlashMenu({ text, setText, textareaRef });
  const schedule = useScheduledStore((s) => s.schedule);
  const takeScheduled = useScheduledStore((s) => s.take);

  // Trocar de conversa remonta o Composer (key no ChatPane): o painel começa fechado e o texto
  // volta do rascunho daquela conversa.
  // Escolher "Responder" também foca, para já sair digitando.
  useEffect(() => textareaRef.current?.focus(), [replyTo]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const togglePanel = (next: Panel) => setPanel((current) => (current === next ? undefined : next));
  const panelRef = useRef<HTMLDivElement>(null);
  const closePanel = useCallback(() => setPanel(undefined), []);
  useDismiss(panelRef, closePanel, !!panel);

  const sendContent = (content: MessageContent) => {
    setNotice(undefined);
    send.mutate(
      { conversationId, kind, content, ...(replyTo ? { replyTo } : {}) },
      { onError: (error) => setNotice(error.message) },
    );
  };

  const sendAttachments = () => {
    if (attachments.length === 0) return;
    if (kind === "group") {
      setNotice("Arquivo em sala ainda não é suportado. Mande direto para a pessoa.");
      return;
    }
    void sendFiles(conversationId, attachments);
    clearAttachments(conversationId);
  };

  const submit = () => {
    sendAttachments();
    if (!text.trim()) return;
    sendContent(contentOf(text));
    setText("");
    typing.reset();
  };

  const scheduleAt = (dueAt: number) => {
    setPanel(undefined);
    if (!text.trim()) return;
    schedule({
      account: currentAccount(),
      conversationId,
      kind,
      content: contentOf(text),
      ...(replyTo ? { replyTo } : {}),
      dueAt,
    });
    setText("");
    setReplyTo(undefined);
    typing.reset();
  };

  // O texto que já estava no campo não se perde: a agendada entra embaixo dele.
  const editScheduled = (item: ScheduledMessage) => {
    takeScheduled(item.id);
    const back = textOfContent(item.content);
    setText((current) => (current.trim() ? `${current}\n${back}` : back));
    if (item.replyTo) setReplyTo(item.replyTo);
    textareaRef.current?.focus();
  };

  const sendSticker = async (sticker: StoredSticker) => {
    setPanel(undefined);
    setNotice(undefined);
    const transport = chooseStickerTransport({ size: sticker.size, encrypt: encrypted });
    const ref = await STICKER_REFS[transport](sticker).catch((error: Error) => {
      setNotice(error.message);
      return undefined;
    });
    if (!ref) return;
    primeStickerCache(queryClient, ref, sticker);
    sendContent({ kind: "sticker", sticker: ref });
  };

  const insertAtCursor = (insert: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setText((t) => t.slice(0, start) + insert + t.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + insert.length, start + insert.length);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashMenu.onKeyDown(event)) return;
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  // Ctrl+V com imagem (print, arquivo copiado) vira anexo; texto colado segue normal.
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return;
    event.preventDefault();
    // Colado não tem arquivo no disco: sem caminho, o envio cria o arquivo em Enviados.
    addAttachments(
      conversationId,
      files.map((file) => ({ file })),
    );
  };

  // App instalado: seletor do sistema, que devolve o caminho (o envio registra o original sem
  // copiar). No navegador não existe caminho: cai no input do HTML.
  const pickAttachments = async () => {
    const picked = platform.pickFiles();
    if (!picked) return fileRef.current?.click();
    const files = await picked.catch(() => []);
    if (files.length > 0) addAttachments(conversationId, files);
    textareaRef.current?.focus();
  };

  const insertCodeBlock = () =>
    insertAtCursor(`${text && !text.endsWith("\n") ? "\n" : ""}\`\`\`\n\n\`\`\``);

  const canSend = text.trim().length > 0 || attachments.length > 0;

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

      <ScheduledBar conversationId={conversationId} onEdit={editScheduled} />

      <AttachmentTray conversationId={conversationId} />

      {notice ? (
        <p className="mb-2 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-300">{notice}</p>
      ) : null}

      <div className="relative flex items-end gap-1 rounded-3xl border border-ink-750 bg-ink-850 p-1.5 shadow-lg shadow-black/20 focus-within:border-brand-500/60">
        {slashMenu.open ? (
          <SlashMenu
            items={slashMenu.items}
            activeIndex={slashMenu.activeIndex}
            onPick={slashMenu.pick}
            onHover={slashMenu.hover}
          />
        ) : null}
        <div ref={panel === "expressions" ? panelRef : undefined} className="relative">
          <IconButton
            active={panel === "expressions"}
            onClick={() => togglePanel("expressions")}
            title="Emoji e figurinhas"
          >
            <Smile className="size-5" />
          </IconButton>
          {panel === "expressions" ? (
            <div className="absolute bottom-12 left-0 z-30">
              <ExpressionPicker onEmoji={insertAtCursor} onSticker={(s) => void sendSticker(s)} />
            </div>
          ) : null}
        </div>
        <IconButton onClick={pickAttachments} title="Anexar arquivo">
          <Paperclip className="size-5" />
        </IconButton>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addAttachments(
              conversationId,
              [...(e.target.files ?? [])].map((file) => ({ file })),
            );
            e.target.value = "";
            textareaRef.current?.focus();
          }}
        />
        <div ref={panel === "effects" ? panelRef : undefined} className="relative">
          <IconButton
            active={panel === "effects"}
            onClick={() => togglePanel("effects")}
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
        <PollButton conversationId={conversationId} kind={kind} />

        <SpellTextarea
          ref={textareaRef}
          rows={1}
          value={text}
          onValueChange={(next) => {
            setText(next);
            typing.notify();
          }}
          onKeyDown={onKeyDown}
          onSelect={slashMenu.onSelect}
          onPaste={onPaste}
          placeholder={encrypted ? "Mensagem cifrada" : "Mensagem"}
          wrapperClassName="flex-1"
          className="selectable max-h-60 min-h-9 resize-none bg-transparent px-2 py-2 text-[14.5px] leading-relaxed text-ink-100 placeholder:text-ink-500 outline-none"
        />

        <div ref={panel === "schedule" ? panelRef : undefined} className="relative">
          <IconButton
            active={panel === "schedule"}
            disabled={!text.trim()}
            onClick={() => togglePanel("schedule")}
            title="Agendar envio"
          >
            <Clock className="size-5" />
          </IconButton>
          {panel === "schedule" ? (
            <div className="absolute right-0 bottom-12 z-30">
              <SchedulePanel onSchedule={scheduleAt} />
            </div>
          ) : null}
        </div>

        <button
          onClick={submit}
          disabled={!canSend || send.isPending}
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-2xl transition-all",
            canSend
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
        Enter envia · Shift+Enter quebra linha · / formata o texto · Ctrl+V cola imagem · botão
        direito na palavra sublinhada mostra sugestões
      </p>
    </div>
  );
};
