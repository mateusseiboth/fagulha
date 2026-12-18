import { ChevronDown } from "lucide-react";

/** Botão de descer quando a lista não está no fim, com quantas chegaram desde que você subiu. */
export const JumpToBottomButton = ({ count, onClick }: { count: number; onClick: () => void }) => (
  <button
    onClick={onClick}
    title="Ir para a última mensagem"
    className="absolute right-6 bottom-4 z-20 flex size-10 animate-pop-in items-center justify-center rounded-full border border-ink-700 bg-ink-850 text-ink-300 shadow-xl shadow-black/40 hover:bg-ink-800 hover:text-ink-100"
  >
    <ChevronDown className="size-5" />
    {count > 0 ? (
      <span className="absolute -top-1.5 -right-1 min-w-5 rounded-full bg-brand-500 px-1.5 text-center text-[11px] leading-5 font-semibold text-white">
        {count > 99 ? "99+" : count}
      </span>
    ) : null}
  </button>
);
