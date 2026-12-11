import { Lock, LockOpen, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ConversationKind, LockSetting } from "@core/encryption/encryptionPolicy";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useEffectiveEncryption } from "@features/chat/useEffectiveEncryption";

const OPTIONS: Array<{ value: LockSetting; label: string; hint: string }> = [
  { value: "auto", label: "Automático", hint: "Cifra para quem usa Dino ou Fagulha." },
  { value: "encrypted", label: "Sempre cifrar", hint: "Quem usa Spark não consegue ler." },
  { value: "plain", label: "Sem criptografia", hint: "Todos os programas conseguem ler." },
];

export const LockToggle = ({
  conversationId,
  kind,
}: {
  conversationId: string;
  kind: ConversationKind;
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const setLock = useChatStore((s) => s.setLock);
  const { lock, encrypted } = useEffectiveEncryption(conversationId, kind);
  const Icon = encrypted ? Lock : LockOpen;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) =>
      !ref.current?.contains(event.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={encrypted ? "Mensagens saem cifradas" : "Mensagens saem sem criptografia"}
        className={cn(
          "flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors",
          encrypted
            ? "bg-ember-500/15 text-ember-400 hover:bg-ember-500/25"
            : "bg-ink-800 text-ink-400 hover:bg-ink-750 hover:text-ink-200",
        )}
      >
        <Icon className="size-4" />
        {encrypted ? "Cifrado" : "Aberto"}
        {lock === "auto" ? <Sparkles className="size-3 opacity-70" /> : null}
      </button>
      {open ? (
        <div className="absolute top-11 right-0 z-30 w-72 animate-pop-in rounded-2xl border border-ink-700 bg-ink-850 p-2 shadow-2xl shadow-black/50">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              onClick={() => {
                setLock(conversationId, o.value);
                setOpen(false);
              }}
              className={cn(
                "w-full rounded-xl px-3 py-2 text-left hover:bg-ink-750",
                lock === o.value && "bg-ink-750",
              )}
            >
              <p className={cn("text-sm", lock === o.value && "text-brand-200")}>{o.label}</p>
              <p className="text-xs text-ink-500">{o.hint}</p>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};
