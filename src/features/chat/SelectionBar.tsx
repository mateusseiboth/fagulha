import { Copy, Forward, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isForwardable } from "@core/chat/forward";
import { isRetractable, isRetracted } from "@core/chat/messageReactions";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { Button } from "@components/ui/Button";
import { Dialog } from "@components/ui/Dialog";
import { useEscapeLayer } from "@hooks/escapeLayers";
import { useChatStore } from "@stores/useChatStore";
import { useForwardStore } from "@stores/useForwardStore";
import { buildCopiedText } from "@features/chat/copiedMessage";
import { useRetractMessage } from "@features/chat/useSendMessage";

const NO_MESSAGES: ChatMessage[] = [];

/** As mensagens marcadas, na ordem da conversa. */
const useSelectedMessages = () => {
  const conversationId = useForwardStore((s) => s.conversationId);
  const selected = useForwardStore((s) => s.selected);
  const messages = useChatStore((s) => s.messages[conversationId ?? ""] ?? NO_MESSAGES);
  const retractions = useChatStore((s) => s.retractions);
  const chosen = messages.filter((m) => selected.includes(m.id));
  return { chosen, retractions };
};

/** Apagar para todos só quando TODAS as marcadas são minhas e ainda não foram apagadas. */
const isAllRetractable = (
  messages: readonly ChatMessage[],
  retractions: Parameters<typeof isRetracted>[0],
) => messages.length > 0 && messages.every((m) => isRetractable(m) && !isRetracted(retractions, m));

const RetractManyDialog = ({
  messages,
  onClose,
}: {
  messages: readonly ChatMessage[];
  onClose: () => void;
}) => {
  const retract = useRetractMessage();
  const [error, setError] = useState<string>();
  const cancel = useForwardStore((s) => s.cancel);
  const apply = async () => {
    try {
      await Promise.all(messages.map((m) => retract.mutateAsync(m)));
      onClose();
      cancel();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível apagar. Tente de novo.");
    }
  };
  const label = messages.length === 1 ? "A mensagem será apagada" : "As mensagens serão apagadas";
  return (
    <Dialog open onClose={onClose} title="Apagar mensagens">
      <p className="text-sm text-ink-300">{label} para todos da conversa.</p>
      <p className="mt-1 text-xs text-ink-500">Quem usa o Spark continua vendo a mensagem.</p>
      {error ? (
        <p className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button variant="danger" disabled={retract.isPending} onClick={() => void apply()}>
          Apagar
        </Button>
      </div>
    </Dialog>
  );
};

/** No lugar do campo de mensagem enquanto há mensagens marcadas: copiar, apagar e encaminhar. */
export const SelectionBar = () => {
  const { chosen, retractions } = useSelectedMessages();
  const cancel = useForwardStore((s) => s.cancel);
  const openPicker = useForwardStore((s) => s.openPicker);
  const [retracting, setRetracting] = useState(false);
  const [copied, setCopied] = useState(false);
  const count = chosen.length;
  const label = count === 1 ? "1 selecionada" : `${count} selecionadas`;

  useEscapeLayer();
  // Esc cancela a seleção; com a janela de destinos ou a confirmação aberta, o Esc é delas.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) =>
      event.key === "Escape" && !useForwardStore.getState().pickerOpen && !retracting && cancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancel, retracting]);

  const copy = async () => {
    await navigator.clipboard.writeText(buildCopiedText(chosen));
    setCopied(true);
    window.setTimeout(cancel, 600);
  };

  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-ink-800 px-6 py-4">
      <button
        onClick={cancel}
        title="Cancelar"
        className="flex size-9 items-center justify-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-ink-100"
      >
        <X className="size-5" />
      </button>
      <span className="flex-1 text-sm text-ink-300">{copied ? "Copiado" : label}</span>
      <Button variant="ghost" onClick={() => void copy()} disabled={count === 0}>
        <Copy className="size-4" />
        Copiar
      </Button>
      <Button
        variant="ghost"
        onClick={() => setRetracting(true)}
        disabled={!isAllRetractable(chosen, retractions)}
        title="Só mensagens suas"
      >
        <Trash2 className="size-4" />
        Apagar
      </Button>
      <Button onClick={openPicker} disabled={!chosen.some(isForwardable)}>
        <Forward className="size-4" />
        Encaminhar
      </Button>
      {retracting ? (
        <RetractManyDialog messages={chosen} onClose={() => setRetracting(false)} />
      ) : null}
    </div>
  );
};
