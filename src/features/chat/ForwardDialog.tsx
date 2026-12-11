import { Check, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { pickForForward } from "@core/chat/forward";
import { sortConversations } from "@core/chat/conversationReducer";
import { localOf } from "@core/xmpp/jid";
import { Avatar } from "@components/ui/Avatar";
import { Button } from "@components/ui/Button";
import { Dialog } from "@components/ui/Dialog";
import { Input } from "@components/ui/Input";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useForwardStore } from "@stores/useForwardStore";
import { forwardMessages, type ForwardDestination } from "@features/chat/forwardActions";
import { displayNameOf } from "@features/xmpp/storeSink";

interface DestinationOption extends ForwardDestination {
  name: string;
}

const NAME_BY_KIND: Record<ForwardDestination["kind"], (id: string) => string> = {
  direct: displayNameOf,
  group: localOf,
};

const withoutAccents = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Conversas recentes primeiro, depois os outros contatos. */
const useDestinations = () => {
  const conversations = useChatStore((s) => s.conversations);
  const roster = useChatStore((s) => s.roster);
  return useMemo(() => {
    const recent: DestinationOption[] = sortConversations(conversations).map((c) => ({
      id: c.id,
      kind: c.kind,
      name: NAME_BY_KIND[c.kind](c.id),
    }));
    const known = new Set(recent.map((d) => d.id));
    const others: DestinationOption[] = roster
      .filter((c) => !known.has(c.jid))
      .map((c) => ({ id: c.jid, kind: "direct", name: c.name || localOf(c.jid) }));
    return [...recent, ...others];
  }, [conversations, roster]);
};

const DestinationRow = ({
  option,
  checked,
  onToggle,
}: {
  option: DestinationOption;
  checked: boolean;
  onToggle: () => void;
}) => (
  <button
    onClick={onToggle}
    className={cn(
      "flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-ink-800",
      checked && "bg-brand-500/10",
    )}
  >
    <Avatar jid={option.id} name={option.name} size="sm" />
    <span className="flex-1 truncate text-sm text-ink-200">{option.name}</span>
    <span
      className={cn(
        "flex size-5 items-center justify-center rounded-full border",
        checked ? "border-brand-500 bg-brand-500 text-white" : "border-ink-600",
      )}
    >
      {checked ? <Check className="size-3" /> : null}
    </span>
  </button>
);

/** Escolhe para quem encaminhar as mensagens selecionadas (pode ser mais de um). */
export const ForwardDialog = () => {
  const open = useForwardStore((s) => s.pickerOpen);
  const closePicker = useForwardStore((s) => s.closePicker);
  const cancel = useForwardStore((s) => s.cancel);
  const destinations = useDestinations();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  const term = withoutAccents(search.trim());
  const visible = destinations.filter((d) => withoutAccents(d.name).includes(term));
  const toggle = (id: string) =>
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const close = () => {
    setChosen([]);
    setSearch("");
    setError(undefined);
    closePicker();
  };

  const send = async () => {
    const { conversationId, selected } = useForwardStore.getState();
    const messages = pickForForward(
      useChatStore.getState().messages[conversationId ?? ""] ?? [],
      new Set(selected),
    );
    setSending(true);
    setError(undefined);
    try {
      await forwardMessages(
        messages,
        destinations.filter((d) => chosen.includes(d.id)),
      );
      close();
      cancel();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível encaminhar. Tente de novo.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} title="Encaminhar para">
      <div className="flex flex-col gap-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar contato ou sala"
          autoFocus
        />
        <div className="max-h-80 overflow-y-auto rounded-2xl border border-ink-750 bg-ink-900 p-1.5">
          {visible.map((d) => (
            <DestinationRow
              key={d.id}
              option={d}
              checked={chosen.includes(d.id)}
              onToggle={() => toggle(d.id)}
            />
          ))}
          {visible.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-500">Nenhum contato encontrado.</p>
          ) : null}
        </div>
        {error ? <p className="text-xs text-red-300">{error}</p> : null}
        <div className="flex justify-end">
          <Button onClick={() => void send()} disabled={chosen.length === 0 || sending}>
            {sending ? <Loader2 className="size-4 animate-spin" /> : null}
            Enviar
          </Button>
        </div>
      </div>
    </Dialog>
  );
};
