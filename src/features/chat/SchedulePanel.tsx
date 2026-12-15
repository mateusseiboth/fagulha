import { useState } from "react";
import {
  isFutureDue,
  parseLocalDateTime,
  SCHEDULE_OPTIONS,
  toLocalDateTimeValue,
} from "@core/chat/scheduledSend";
import { Button } from "@components/ui/Button";

const HOUR_MS = 60 * 60 * 1000;

/** Horários prontos e um campo para escolher data e hora. */
export const SchedulePanel = ({ onSchedule }: { onSchedule: (dueAt: number) => void }) => {
  const [custom, setCustom] = useState(() => toLocalDateTimeValue(Date.now() + HOUR_MS));
  const [problem, setProblem] = useState<string>();
  const [earliest] = useState(() => toLocalDateTimeValue(Date.now()));

  const scheduleCustom = () => {
    const dueAt = parseLocalDateTime(custom);
    if (!isFutureDue(dueAt, Date.now())) return setProblem("Escolha um horário no futuro.");
    onSchedule(dueAt);
  };

  return (
    <div className="w-64 animate-pop-in rounded-2xl border border-ink-700 bg-ink-850 p-1.5 shadow-2xl">
      <p className="px-3 pt-1.5 pb-1 text-xs font-medium text-ink-400">Enviar mais tarde</p>
      {SCHEDULE_OPTIONS.map((option) => (
        <button
          key={option.id}
          onClick={() => onSchedule(option.dueAt(new Date()))}
          className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-ink-750"
        >
          {option.label}
        </button>
      ))}
      <div className="mt-1 flex flex-col gap-2 border-t border-ink-750 px-1.5 pt-2.5 pb-1">
        <input
          type="datetime-local"
          value={custom}
          min={earliest}
          onChange={(e) => {
            setCustom(e.target.value);
            setProblem(undefined);
          }}
          onKeyDown={(e) => e.key === "Enter" && scheduleCustom()}
          className="h-9 rounded-xl border border-ink-700 bg-ink-900 px-2 text-sm outline-none focus:border-brand-500"
        />
        {problem ? <p className="px-1 text-xs text-red-300">{problem}</p> : null}
        <Button className="h-9" onClick={scheduleCustom}>
          Agendar
        </Button>
      </div>
    </div>
  );
};
