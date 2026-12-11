import { Check, CheckCheck } from "lucide-react";
import { statusOf, type MessageStatus } from "@core/chat/messageStatus";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { useChatStore } from "@stores/useChatStore";

const NO_MESSAGES: ChatMessage[] = [];

const TICKS: Record<MessageStatus, { icon: React.ReactNode; label: string }> = {
  sent: { icon: <Check className="size-3.5" />, label: "Enviada" },
  received: { icon: <CheckCheck className="size-3.5" />, label: "Entregue" },
  displayed: { icon: <CheckCheck className="size-3.5 text-ember-400" />, label: "Lida" },
};

/** ✓ enviada, ✓✓ entregue, ✓✓ laranja lida. Só nas minhas mensagens. */
export const DeliveryTicks = ({ message }: { message: ChatMessage }) => {
  const status = useChatStore((s) =>
    statusOf(
      s.messages[message.conversationId] ?? NO_MESSAGES,
      s.markers[message.conversationId],
      message.id,
    ),
  );
  const tick = TICKS[status];
  return (
    <span title={tick.label} aria-label={tick.label}>
      {tick.icon}
    </span>
  );
};
