import type { SlashCommand } from "@core/chat/slashCommands";
import { cn } from "@lib/cn";

/** Lista do "/" acima do campo. O mouse não tira o foco do campo: dá para seguir digitando. */
export const SlashMenu = ({
  items,
  activeIndex,
  onPick,
  onHover,
}: {
  items: SlashCommand[];
  activeIndex: number;
  onPick: (command: SlashCommand) => void;
  onHover: (index: number) => void;
}) => (
  <div
    role="listbox"
    aria-label="Formatação"
    className="absolute bottom-full left-0 z-30 mb-2 max-h-80 w-80 animate-pop-in overflow-y-auto rounded-2xl border border-ink-700 bg-ink-850 p-1.5 shadow-2xl"
  >
    {items.map((command, index) => (
      <button
        key={command.id}
        type="button"
        role="option"
        aria-selected={index === activeIndex}
        ref={index === activeIndex ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
        onMouseDown={(event) => {
          event.preventDefault();
          onPick(command);
        }}
        onMouseEnter={() => onHover(index)}
        className={cn(
          "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm",
          index === activeIndex ? "bg-ink-750 text-ink-50" : "text-ink-200",
        )}
      >
        <span>{command.label}</span>
        <span className="truncate font-mono text-xs text-ink-500">{command.hint}</span>
      </button>
    ))}
  </div>
);
