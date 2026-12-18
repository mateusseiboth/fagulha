import { Check, ChartBar } from "lucide-react";
import { ME } from "@core/chat/messageReactions";
import { myVote, tallyPoll, toggleVote, type PollContent, type PollTally } from "@core/chat/poll";
import { resourceOf } from "@core/xmpp/jid";
import type { Actor, ChatMessage } from "@core/xmpp/stanzas/message";
import { cn } from "@lib/cn";
import { useChatStore } from "@stores/useChatStore";
import { useVoteInPoll } from "@features/chat/useSendMessage";
import { displayNameOf } from "@features/xmpp/storeSink";

const NO_VOTES = {};

/** Marca da opção: escolhida ou não, sobre o balão laranja (minha) ou o cinza (recebida). */
const MARK_STYLE = {
  out: { on: "border-white bg-white text-brand-600", off: "border-white/60" },
  in: { on: "border-brand-500 bg-brand-500 text-white", off: "border-ink-500" },
} as const;

/** "me" sou eu; "peer" é o contato da direta; na sala, o ocupante (sala/apelido). */
const nameOfActor = (actor: Actor, conversationId: string) =>
  ({ [ME]: "Você", peer: displayNameOf(conversationId) })[actor] ?? resourceOf(actor);

const votersLabel = (tally: PollTally, conversationId: string) =>
  tally.actors.map((actor) => nameOfActor(actor, conversationId)).join(", ");

const OptionRow = ({
  tally,
  total,
  multiple,
  outgoing,
  conversationId,
  onPick,
}: {
  tally: PollTally;
  total: number;
  multiple: boolean;
  outgoing: boolean;
  conversationId: string;
  onPick: () => void;
}) => {
  const percent = total === 0 ? 0 : Math.round((tally.actors.length / total) * 100);
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onPick();
      }}
      title={votersLabel(tally, conversationId) || "Nenhum voto"}
      className="flex w-full flex-col gap-1 rounded-lg px-1 py-1 text-left hover:bg-well"
    >
      <span className="flex items-center gap-2">
        <span
          className={cn(
            "flex size-4 shrink-0 items-center justify-center border",
            multiple ? "rounded" : "rounded-full",
            MARK_STYLE[outgoing ? "out" : "in"][tally.mine ? "on" : "off"],
          )}
        >
          {tally.mine ? <Check className="size-3" /> : null}
        </span>
        <span className="flex-1 break-words">{tally.option.text}</span>
        <span className="text-xs tabular-nums opacity-75">{tally.actors.length}</span>
      </span>
      <span className={cn("h-1 rounded-full", outgoing ? "bg-white/20" : "bg-ink-700")}>
        <span
          className={cn(
            "block h-full rounded-full transition-[width]",
            outgoing ? "bg-white" : "bg-brand-500",
          )}
          style={{ width: `${percent}%` }}
        />
      </span>
    </button>
  );
};

/** Enquete dentro do balão: clicar na opção vota (ou troca o voto); o número de votos ao lado. */
export const PollCard = ({ poll, message }: { poll: PollContent; message: ChatMessage }) => {
  const byConversation = useChatStore((s) => s.votes[message.conversationId] ?? NO_VOTES);
  const votes = { [message.conversationId]: byConversation };
  const { tallies, voters } = tallyPoll(votes, message, poll);
  const mine = myVote(votes, message);
  const vote = useVoteInPoll();
  const outgoing = message.direction === "out";
  const pick = (optionId: string) =>
    vote.mutate({ message, options: toggleVote(mine, optionId, poll.multiple) });

  return (
    <div className="flex min-w-64 flex-col gap-2">
      <p className="flex items-start gap-2 font-semibold">
        <ChartBar className="mt-1 size-4 shrink-0 opacity-80" />
        <span className="break-words">{poll.question}</span>
      </p>
      <p className="-mt-1 text-xs opacity-70">
        {poll.multiple ? "Escolha uma ou mais opções" : "Escolha uma opção"}
      </p>
      <div className="flex flex-col gap-1">
        {tallies.map((tally) => (
          <OptionRow
            key={tally.option.id}
            tally={tally}
            total={voters}
            multiple={poll.multiple}
            outgoing={outgoing}
            conversationId={message.conversationId}
            onPick={() => pick(tally.option.id)}
          />
        ))}
      </div>
      <p className="text-xs opacity-70">
        {voters === 1 ? "1 pessoa votou" : `${voters} pessoas votaram`}
      </p>
      {vote.error ? <p className="text-xs text-red-300">{vote.error.message}</p> : null}
    </div>
  );
};
