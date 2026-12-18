import { Check, Loader2, Lock, LockOpen, Megaphone } from "lucide-react";
import { useMemo, useState } from "react";
import { findClientsOf, groupContacts } from "@core/chat/contacts";
import { groupRecipientsByEncryption, isCryptoUser } from "@core/encryption/encryptionPolicy";
import { useAccountStore } from "@stores/useAccountStore";
import { Button } from "@components/ui/Button";
import { Dialog } from "@components/ui/Dialog";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";
import { useSendToMany } from "@features/chat/useSendMessage";

export const MassMessageDialog = () => {
  const open = useUiStore((s) => s.massMessageOpen);
  const close = useUiStore((s) => s.closeMassMessage);
  const roster = useChatStore((s) => s.roster);
  const presences = useChatStore((s) => s.presences);
  const lastKnown = useChatStore((s) => s.lastKnownClients);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ sent: number; failed: number } | undefined>();
  const send = useSendToMany();

  const groups = useMemo(() => groupContacts(roster), [roster]);
  const recipients = [...selected].map((jid) => ({
    jid,
    clients: findClientsOf(presences, jid, lastKnown),
  }));
  const me = useAccountStore((s) => s.me) ?? "";
  const split = groupRecipientsByEncryption(recipients, me);

  const toggle = (jids: string[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      jids.forEach((j) => (on ? next.add(j) : next.delete(j)));
      return next;
    });

  // Quem falhou continua marcado (e o texto fica) para tentar de novo só para eles.
  const submit = () =>
    send.mutate(
      { recipients: [...selected], content: { kind: "text", text: text.trim() } },
      {
        onSuccess: ({ sent, failed }) => {
          setResult({ sent: sent.length, failed: failed.length });
          setSelected(new Set(failed));
          if (failed.length === 0) setText("");
        },
      },
    );

  return (
    <Dialog open={open} onClose={close} title="Mensagem em massa">
      <div className="flex flex-col gap-4">
        <div className="max-h-64 overflow-y-auto rounded-2xl border border-ink-750 bg-ink-900 p-2">
          {groups.map(([group, contacts]) => {
            const jids = contacts.map((c) => c.jid);
            const all = jids.every((j) => selected.has(j));
            return (
              <div key={group} className="mb-1">
                <button
                  onClick={() => toggle(jids, !all)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold tracking-wide text-ink-400 uppercase hover:bg-ink-800"
                >
                  <span
                    className={cn(
                      "flex size-4 items-center justify-center rounded border border-ink-600",
                      all && "border-brand-500 bg-brand-500 text-white",
                    )}
                  >
                    {all ? <Check className="size-3" /> : null}
                  </span>
                  {group} <span className="font-normal normal-case">({contacts.length})</span>
                </button>
                <div className="flex flex-wrap gap-1.5 px-2 py-1">
                  {contacts.map((c) => (
                    <button
                      key={c.jid}
                      onClick={() => toggle([c.jid], !selected.has(c.jid))}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs transition-colors",
                        selected.has(c.jid)
                          ? "border-brand-500/60 bg-brand-500/15 text-brand-200"
                          : "border-ink-700 text-ink-400 hover:text-ink-200",
                      )}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder="Escreva o aviso"
          className="selectable w-full resize-none rounded-2xl border border-ink-700 bg-ink-900 p-3 text-sm outline-none focus:border-brand-500"
        />

        <div className="flex items-center justify-between gap-3">
          <div className="flex gap-3 text-xs text-ink-400">
            {isCryptoUser(me) ? (
              <>
                <span className="flex items-center gap-1">
                  <Lock className="size-3.5 text-ember-400" /> {split.encrypted.length} cifrado
                </span>
                <span className="flex items-center gap-1">
                  <LockOpen className="size-3.5" /> {split.plain.length} aberto
                </span>
              </>
            ) : null}
            {result?.sent ? (
              <span className="text-emerald-400">Enviado para {result.sent} pessoas.</span>
            ) : null}
            {result?.failed ? (
              <span className="text-red-300">
                Não foi para {result.failed}. Envie de novo para os que ficaram marcados.
              </span>
            ) : null}
          </div>
          <Button onClick={submit} disabled={selected.size === 0 || !text.trim() || send.isPending}>
            {send.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Megaphone className="size-4" />
            )}
            Enviar para {selected.size}
          </Button>
        </div>
        {send.error ? <p className="text-xs text-red-300">{send.error.message}</p> : null}
      </div>
    </Dialog>
  );
};
