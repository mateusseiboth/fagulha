import {
  Code2,
  FileText,
  Loader2,
  Paperclip,
  SendHorizontal,
  Smile,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { previewOf } from "@core/chat/preview";
import type { DinoEvent, MessageContent } from "@core/dino/dinoContent";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { chooseStickerTransport, maxInlineStickerBytes } from "@core/stickers/stickerPolicy";
import { formatBytes } from "@core/transfer/transferPolicy";
import { IconButton } from "@components/ui/Button";
import { cn } from "@lib/cn";
import { platform } from "@lib/platform";
import { useChatStore } from "@stores/useChatStore";
import { useAttachments, useComposerStore } from "@stores/useComposerStore";
import { ExpressionPicker } from "@features/emoji/ExpressionPicker";
import type { StoredSticker } from "@features/stickers/stickerLibrary";
import { sendFiles } from "@features/transfer/fileActions";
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

type Panel = "expressions" | "effects" | undefined;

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

const AttachmentTray = ({ conversationId }: { conversationId: string }) => {
  const files = useAttachments(conversationId);
  const remove = useComposerStore((s) => s.removeAttachment);
  if (files.length === 0) return null;

  return (
    <div className="mb-2 flex animate-fade-in gap-2 overflow-x-auto rounded-2xl border border-ink-750 bg-ink-850 p-2">
      {files.map((a) => (
        <div
          key={a.id}
          className="group relative flex w-28 shrink-0 flex-col items-center gap-1 rounded-xl bg-ink-800 p-2"
        >
          {a.previewUrl ? (
            <img
              src={a.previewUrl}
              alt={a.file.name}
              className="h-16 w-full rounded-lg object-cover"
            />
          ) : (
            <span className="flex h-16 w-full items-center justify-center rounded-lg bg-ink-750 text-ink-400">
              <FileText className="size-7" />
            </span>
          )}
          <p className="w-full truncate text-center text-[11px] text-ink-300">
            {a.file.name || "imagem colada"}
          </p>
          <p className="text-[10px] text-ink-500">{formatBytes(a.file.size)}</p>
          <button
            onClick={() => remove(conversationId, a.id)}
            title="Tirar"
            className="absolute -top-1.5 -right-1.5 hidden size-5 items-center justify-center rounded-full bg-ink-900 text-ink-300 shadow group-hover:flex hover:text-red-300"
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
};

export const Composer = ({
  conversationId,
  kind,
}: {
  conversationId: string;
  kind: ConversationKind;
}) => {
  const [text, setText] = useState("");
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

  // Trocar de conversa remonta o Composer (key no ChatPane): texto e painel começam limpos.
  useEffect(() => textareaRef.current?.focus(), []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const togglePanel = (next: Panel) => setPanel((current) => (current === next ? undefined : next));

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
    const trimmed = text.trim();
    sendAttachments();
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

      <AttachmentTray conversationId={conversationId} />

      {notice ? (
        <p className="mb-2 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-300">{notice}</p>
      ) : null}

      <div className="relative flex items-end gap-1 rounded-3xl border border-ink-750 bg-ink-850 p-1.5 shadow-lg shadow-black/20 focus-within:border-brand-500/60">
        <div className="relative">
          <IconButton
            active={panel === "expressions"}
            onClick={() => togglePanel("expressions")}
            title="Emoji e figurinhas"
          >
            <Smile className="size-5" />
          </IconButton>
          {panel === "expressions" ? (
            <div className="absolute bottom-12 left-0 z-30">
              <ExpressionPicker onEmoji={insertAtCursor} onSticker={sendSticker} />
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
        <div className="relative">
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

        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            typing.notify();
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={encrypted ? "Mensagem cifrada" : "Mensagem"}
          className="selectable max-h-60 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[14.5px] leading-relaxed text-ink-100 placeholder:text-ink-500 outline-none"
        />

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
        Enter envia · Shift+Enter quebra linha · Ctrl+V cola imagem · arraste arquivos para a
        conversa
      </p>
    </div>
  );
};
