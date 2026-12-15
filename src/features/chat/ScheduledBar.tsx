import { Clock, Pencil, SendHorizontal, X } from "lucide-react";
import { useState } from "react";
import { previewOf } from "@core/chat/preview";
import { formatDueAt } from "@core/chat/scheduledSend";
import { IconButton } from "@components/ui/Button";
import {
  useScheduledFor,
  useScheduledStore,
  type ScheduledMessage,
} from "@stores/useScheduledStore";
import { sendScheduledNow } from "@features/chat/scheduledSender";

const Row = ({
  item,
  now,
  onEdit,
}: {
  now: number;
  item: ScheduledMessage;
  onEdit: (item: ScheduledMessage) => void;
}) => {
  const take = useScheduledStore((s) => s.take);
  return (
    <div className="flex items-center gap-3 px-4 py-1.5">
      <Clock className="size-4 shrink-0 text-brand-300" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-brand-300">
          Agendada para {formatDueAt(item.dueAt, now)}
        </p>
        <p className="truncate text-xs text-ink-400">{previewOf(item.content)}</p>
      </div>
      <IconButton onClick={() => sendScheduledNow(item.id)} title="Enviar agora">
        <SendHorizontal className="size-4" />
      </IconButton>
      <IconButton onClick={() => onEdit(item)} title="Editar">
        <Pencil className="size-4" />
      </IconButton>
      <IconButton onClick={() => take(item.id)} title="Cancelar agendamento">
        <X className="size-4" />
      </IconButton>
    </div>
  );
};

/** As agendadas desta conversa, em cima do campo de mensagem. */
export const ScheduledBar = ({
  conversationId,
  onEdit,
}: {
  conversationId: string;
  onEdit: (item: ScheduledMessage) => void;
}) => {
  const scheduled = useScheduledFor(conversationId);
  // "hoje" e "amanhã" contam a partir de quando a conversa abriu.
  const [now] = useState(Date.now);
  if (scheduled.length === 0) return null;
  return (
    <div className="mb-2 max-h-36 animate-fade-in overflow-y-auto rounded-2xl border border-ink-750 bg-ink-850 py-1">
      {scheduled.map((item) => (
        <Row key={item.id} item={item} now={now} onEdit={onEdit} />
      ))}
    </div>
  );
};
