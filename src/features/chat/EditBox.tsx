import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { SpellTextarea } from "@features/spelling/SpellTextarea";

const MAX_HEIGHT_PX = 240;

/** Edição no próprio balão (empresa, WhatsApp e Telegram). Se não salvar, o texto continua aqui. */
export const EditBox = ({
  initial,
  onSave,
  onClose,
}: {
  initial: string;
  onSave: (text: string) => Promise<void>;
  onClose: () => void;
}) => {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [draft]);

  const save = async () => {
    const text = draft.trimEnd();
    if (saving || !text.trim()) return;
    if (text === initial) return onClose();
    setSaving(true);
    setError(undefined);
    try {
      await onSave(text);
      onClose();
    } catch (e) {
      setSaving(false);
      setError((e as Error).message);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      return onClose();
    }
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void save();
  };

  return (
    <div className="w-96 max-w-full">
      <SpellTextarea
        ref={ref}
        rows={1}
        value={draft}
        readOnly={saving}
        aria-label="Editar mensagem"
        onValueChange={setDraft}
        onKeyDown={onKeyDown}
        wrapperClassName="rounded-lg bg-well"
        className="selectable resize-none bg-transparent p-2 text-[14.5px] leading-relaxed outline-none"
      />
      <p className="mt-1 text-[11px] opacity-75">{error ?? "Enter salva · Esc cancela"}</p>
    </div>
  );
};
