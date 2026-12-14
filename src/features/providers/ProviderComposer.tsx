import { useDismiss } from "@hooks/useDismiss";
import { Loader2, Mic, Paperclip, SendHorizontal, Smile, Square, Trash2, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { sendKindOf } from "@core/sidecar/providerMedia";
import type { ExternalProvider, SidecarMessage, StickerItem } from "@core/sidecar/sidecarTypes";
import { fromBase64 } from "@core/encoding/base64";
import { IconButton } from "@components/ui/Button";
import { cn } from "@lib/cn";
import { platform } from "@lib/platform";
import { useAttachments, useComposerStore, type Attachment } from "@stores/useComposerStore";
import { AttachmentTray } from "@features/chat/AttachmentTray";
import { ExpressionPicker } from "@features/emoji/ExpressionPicker";
import type { StoredSticker } from "@features/stickers/stickerLibrary";
import {
  sendAccountSticker,
  sendProviderBytes,
  sendProviderMedia,
} from "@features/providers/providerService";
import { AccountStickerPicker } from "@features/providers/AccountStickerPicker";
import { useSendProviderMessage } from "@features/providers/useProviderMessages";
import { useVoiceRecorder } from "@features/providers/useVoiceRecorder";
import { useDraft } from "@stores/useDraftStore";
import { SpellTextarea } from "@features/spelling/SpellTextarea";
import { composerKey } from "@features/providers/composerKey";

const PROVIDER_NAME: Record<ExternalProvider, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};

const previewOf = (m: SidecarMessage) => m.text ?? m.media?.caption ?? m.media?.fileName ?? "Mídia";

/** Anexo com caminho (arrastado/escolhido) vai pelo original; colado vira arquivo temporário. */
const sendAttachment = async (
  provider: ExternalProvider,
  chatId: string,
  attachment: Attachment,
  extra: { caption?: string; replyToId?: string },
) => {
  const mime = attachment.mime;
  const base = {
    chatId,
    kind: sendKindOf(mime),
    mime,
    fileName: attachment.name || "imagem.png",
    ...extra,
  };
  if (attachment.path) return sendProviderMedia(provider, { ...base, path: attachment.path });
  return sendProviderBytes(provider, {
    ...base,
    name: base.fileName,
    bytes: new Uint8Array((await attachment.file?.arrayBuffer()) ?? new ArrayBuffer(0)),
  });
};

const RecordingBar = ({
  startedAt,
  onStop,
  onCancel,
}: {
  startedAt: number;
  onStop: () => void;
  onCancel: () => void;
}) => {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <div className="flex flex-1 items-center gap-3 px-3">
      <span className="size-2.5 animate-pulse rounded-full bg-red-500" />
      <span className="flex-1 text-sm text-ink-200 tabular-nums">
        Gravando {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </span>
      <IconButton onClick={onCancel} title="Descartar">
        <Trash2 className="size-5" />
      </IconButton>
      <button
        onClick={onStop}
        title="Enviar áudio"
        className="flex size-10 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 text-white"
      >
        <Square className="size-4" />
      </button>
    </div>
  );
};

export const ProviderComposer = ({
  provider,
  chatId,
  replyTo,
  onClearReply,
}: {
  provider: ExternalProvider;
  chatId: string;
  replyTo?: SidecarMessage;
  onClearReply: () => void;
}) => {
  const key = composerKey(provider, chatId);
  const [text, setText] = useDraft(key);
  const [picker, setPicker] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const closePicker = useCallback(() => setPicker(false), []);
  useDismiss(pickerRef, closePicker, picker);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachments = useAttachments(key);
  const addAttachments = useComposerStore((s) => s.addAttachments);
  const clearAttachments = useComposerStore((s) => s.clearAttachments);
  const sendText = useSendProviderMessage(provider);
  const voice = useVoiceRecorder();

  // Abrir a conversa ou escolher "Responder" foca o campo, para já sair digitando.
  useEffect(() => textareaRef.current?.focus(), [replyTo]);

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setNotice(undefined);
    try {
      await task();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const replyExtra = () => (replyTo ? { replyToId: replyTo.id } : {});

  /** O texto vira legenda do primeiro anexo, como no WhatsApp. */
  const submit = () => {
    const body = text.trim();
    if (!body && attachments.length === 0) return;
    const pending = attachments;
    const reply = replyExtra();
    setText("");
    clearAttachments(key);
    onClearReply();
    void run(async () => {
      for (const [index, attachment] of pending.entries()) {
        await sendAttachment(provider, chatId, attachment, {
          ...(index === 0 && body ? { caption: body } : {}),
          ...(index === 0 ? reply : {}),
        });
      }
      if (pending.length === 0) await sendText.mutateAsync({ chatId, text: body, ...reply });
    });
  };

  const sendSticker = (sticker: StoredSticker) => {
    setPicker(false);
    const bytes = fromBase64(sticker.data);
    if (!bytes) return;
    void run(() =>
      sendProviderBytes(provider, {
        chatId,
        kind: "sticker",
        mime: sticker.mime,
        name: "figurinha.png",
        bytes,
        ...replyExtra(),
      }),
    );
  };

  const sendAccountStickerItem = (item: StickerItem) => {
    setPicker(false);
    void run(() => sendAccountSticker(provider, chatId, item.id, replyTo?.id));
  };

  const pickFiles = async () => {
    const picked = await platform.pickFiles()?.catch(() => []);
    if (picked?.length) addAttachments(key, picked);
    textareaRef.current?.focus();
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return;
    event.preventDefault();
    addAttachments(
      key,
      files.map((file) => ({ file })),
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const stopVoice = () =>
    void run(async () => {
      const recording = await voice.finish();
      if (!recording) return;
      await sendProviderBytes(provider, {
        chatId,
        kind: "voice",
        mime: recording.mime,
        name: recording.name,
        bytes: recording.bytes,
        ...replyExtra(),
      });
    });

  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setText((t) => t.slice(0, start) + emoji + t.slice(end));
  };

  const canSend = text.trim().length > 0 || attachments.length > 0;

  return (
    <div className="shrink-0 px-6 pt-2 pb-5">
      {replyTo ? (
        <div className="mb-2 flex items-center gap-3 rounded-2xl border border-ink-750 bg-ink-850 px-4 py-2">
          <div className="min-w-0 flex-1 border-l-2 border-brand-400 pl-3">
            <p className="text-xs font-medium text-brand-300">
              Respondendo {replyTo.fromMe ? "a você" : replyTo.senderName}
            </p>
            <p className="truncate text-xs text-ink-400">{previewOf(replyTo)}</p>
          </div>
          <IconButton onClick={onClearReply} aria-label="Cancelar resposta">
            <X className="size-4" />
          </IconButton>
        </div>
      ) : null}
      <AttachmentTray conversationId={key} />
      {notice ? (
        <p className="mb-2 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-300">{notice}</p>
      ) : null}

      <div className="relative flex items-end gap-1 rounded-3xl border border-ink-750 bg-ink-850 p-1.5 focus-within:border-brand-500/60">
        {voice.recording ? (
          <RecordingBar startedAt={voice.startedAt} onStop={stopVoice} onCancel={voice.cancel} />
        ) : (
          <>
            <div ref={pickerRef} className="relative">
              <IconButton
                active={picker}
                onClick={() => setPicker((v) => !v)}
                title="Emoji e figurinhas"
              >
                <Smile className="size-5" />
              </IconButton>
              {picker ? (
                <div className="absolute bottom-12 left-0 z-30">
                  <ExpressionPicker
                    onEmoji={insertEmoji}
                    onSticker={sendSticker}
                    extraTabs={[
                      {
                        id: "account",
                        label: PROVIDER_NAME[provider],
                        render: () => (
                          <AccountStickerPicker
                            provider={provider}
                            onPick={sendAccountStickerItem}
                          />
                        ),
                      },
                    ]}
                  />
                </div>
              ) : null}
            </div>
            <IconButton onClick={() => void pickFiles()} title="Anexar arquivo">
              <Paperclip className="size-5" />
            </IconButton>
            <SpellTextarea
              ref={textareaRef}
              rows={1}
              value={text}
              onValueChange={setText}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              placeholder={`Mensagem no ${PROVIDER_NAME[provider]}`}
              wrapperClassName="flex-1"
              className="selectable max-h-60 min-h-9 resize-none bg-transparent px-2 py-2 text-[14.5px] outline-none placeholder:text-ink-500"
            />
            {canSend ? (
              <button
                onClick={submit}
                aria-label="Enviar"
                className="flex size-10 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-lg"
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <SendHorizontal className="size-4" />
                )}
              </button>
            ) : (
              <button
                onClick={() => void voice.start().catch((e: Error) => setNotice(e.message))}
                title="Gravar áudio"
                className={cn(
                  "flex size-10 items-center justify-center rounded-2xl bg-ink-800 text-ink-300 hover:bg-ink-750 hover:text-ink-100",
                  busy && "opacity-60",
                )}
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Mic className="size-5" />}
              </button>
            )}
          </>
        )}
      </div>
      <p className="mt-1.5 px-3 text-[11px] text-ink-600">
        Enter envia · Ctrl+V cola imagem · arraste arquivos · microfone grava áudio
      </p>
    </div>
  );
};
