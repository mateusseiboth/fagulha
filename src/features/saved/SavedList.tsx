import { BellRing, Star, X } from "lucide-react";
import { formatListTime, previewOf } from "@core/chat/preview";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { useChatStore } from "@stores/useChatStore";
import { useSavedStore } from "@stores/useSavedStore";
import { useUiStore } from "@stores/useUiStore";
import { displayNameOf } from "@features/xmpp/storeSink";

const timeFormat = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const HIGHLIGHT_MS = 4000;

/** Abre a conversa e, se a mensagem estiver carregada, rola até ela e destaca por um instante. */
const goTo = (message: ChatMessage) => {
  useChatStore
    .getState()
    .openConversation(message.conversationId, message.type === "groupchat" ? "group" : "direct");
  const ui = useUiStore.getState();
  ui.setSidebarTab("conversations");
  ui.focusMessage(message.id);
  window.setTimeout(() => {
    if (useUiStore.getState().focusMessageId === message.id) ui.focusMessage(undefined);
  }, HIGHLIGHT_MS);
};

const authorOf = (message: ChatMessage) => {
  if (message.direction === "out") return "Você";
  return message.type === "groupchat" ? (message.senderName ?? "") : displayNameOf(message.from);
};

const Item = ({
  message,
  meta,
  onRemove,
  removeLabel,
}: {
  message: ChatMessage;
  meta: string;
  onRemove: () => void;
  removeLabel: string;
}) => (
  <div className="group relative rounded-2xl hover:bg-ink-800">
    <button onClick={() => goTo(message)} className="w-full px-3 py-2.5 pr-10 text-left">
      <p className="flex items-baseline justify-between gap-2 text-xs text-ink-500">
        <span className="truncate font-medium text-ink-300">
          {authorOf(message)} · {displayNameOf(message.conversationId)}
        </span>
        <span className="shrink-0">{meta}</span>
      </p>
      <p className="mt-0.5 line-clamp-3 text-sm whitespace-pre-wrap text-ink-200">
        {previewOf(message.content)}
      </p>
    </button>
    <button
      onClick={onRemove}
      title={removeLabel}
      className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full text-ink-500 opacity-0 group-hover:opacity-100 hover:bg-ink-750 hover:text-ink-100"
    >
      <X className="size-4" />
    </button>
  </div>
);

const SectionTitle = ({ icon, children }: { icon: React.ReactNode; children: string }) => (
  <h3 className="flex items-center gap-2 px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-ink-500 uppercase">
    {icon}
    {children}
  </h3>
);

/** Aba "Salvas": lembretes marcados e mensagens salvas, para achar depois. */
export const SavedList = () => {
  const saved = useSavedStore((s) => s.saved);
  const reminders = useSavedStore((s) => s.reminders);
  const toggleSaved = useSavedStore((s) => s.toggleSaved);
  const removeReminder = useSavedStore((s) => s.removeReminder);

  if (saved.length === 0 && reminders.length === 0)
    return (
      <div className="flex flex-col items-center gap-3 px-6 pt-16 text-center text-sm text-ink-500">
        <Star className="size-8 text-ink-600" />
        Nenhuma mensagem salva.
        <span className="text-xs">
          Passe o mouse na mensagem e use os três pontos para salvar ou criar um lembrete.
        </span>
      </div>
    );

  return (
    <div className="flex flex-col gap-0.5">
      {reminders.length > 0 ? (
        <SectionTitle icon={<BellRing className="size-3.5" />}>Lembretes</SectionTitle>
      ) : null}
      {reminders.map((r) => (
        <Item
          key={r.id}
          message={r.message}
          meta={timeFormat.format(r.dueAt)}
          onRemove={() => removeReminder(r.id)}
          removeLabel="Cancelar lembrete"
        />
      ))}
      {saved.length > 0 ? (
        <SectionTitle icon={<Star className="size-3.5" />}>Salvas</SectionTitle>
      ) : null}
      {saved.map((item) => (
        <Item
          key={item.key}
          message={item.message}
          meta={formatListTime(item.message.timestamp)}
          onRemove={() => toggleSaved(item.message)}
          removeLabel="Tirar das salvas"
        />
      ))}
    </div>
  );
};
