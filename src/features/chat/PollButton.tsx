import { ChartBar, Plus, X } from "lucide-react";
import { useState } from "react";
import { createPoll, isValidPoll, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS } from "@core/chat/poll";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import { Button, IconButton } from "@components/ui/Button";
import { Dialog } from "@components/ui/Dialog";
import { Field, Input } from "@components/ui/Input";
import { useSendPoll } from "@features/chat/useSendMessage";

const EMPTY_OPTIONS = Array.from({ length: POLL_MIN_OPTIONS }, () => "");

const PollForm = ({
  conversationId,
  kind,
  onDone,
}: {
  conversationId: string;
  kind: ConversationKind;
  onDone: () => void;
}) => {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(EMPTY_OPTIONS);
  const [multiple, setMultiple] = useState(false);
  const send = useSendPoll();
  const poll = createPoll(question, options, multiple);
  const setOption = (index: number, value: string) =>
    setOptions((current) => current.with(index, value));
  const removeOption = (index: number) =>
    setOptions((current) => current.filter((_, i) => i !== index));

  const submit = () => send.mutate({ conversationId, kind, poll }, { onSuccess: onDone });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (isValidPoll(poll)) submit();
      }}
    >
      <Field label="Pergunta">
        <Input
          autoFocus
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ex.: Que horas fazemos a reunião?"
        />
      </Field>
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium tracking-wide text-ink-300">Opções</span>
        {options.map((option, index) => (
          <div key={index} className="flex items-center gap-2">
            <Input
              value={option}
              onChange={(e) => setOption(index, e.target.value)}
              placeholder={`Opção ${index + 1}`}
            />
            {options.length > POLL_MIN_OPTIONS ? (
              <IconButton
                type="button"
                onClick={() => removeOption(index)}
                aria-label="Tirar opção"
              >
                <X className="size-4" />
              </IconButton>
            ) : null}
          </div>
        ))}
        {options.length < POLL_MAX_OPTIONS ? (
          <Button
            type="button"
            variant="ghost"
            className="self-start"
            onClick={() => setOptions((current) => [...current, ""])}
          >
            <Plus className="size-4" />
            Adicionar opção
          </Button>
        ) : null}
      </div>
      <label className="flex items-center gap-2 text-sm text-ink-300">
        <input
          type="checkbox"
          checked={multiple}
          onChange={(e) => setMultiple(e.target.checked)}
          className="size-4 accent-brand-500"
        />
        Permitir mais de uma resposta
      </label>
      {send.error ? (
        <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {send.error.message}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!isValidPoll(poll) || send.isPending}>
          Enviar enquete
        </Button>
      </div>
    </form>
  );
};

/** Botão do campo de mensagem que abre o formulário da enquete. */
export const PollButton = ({
  conversationId,
  kind,
}: {
  conversationId: string;
  kind: ConversationKind;
}) => {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <IconButton onClick={() => setOpen(true)} title="Enquete">
        <ChartBar className="size-5" />
      </IconButton>
      {open ? (
        <Dialog open onClose={close} title="Nova enquete">
          <PollForm conversationId={conversationId} kind={kind} onDone={close} />
        </Dialog>
      ) : null}
    </>
  );
};
