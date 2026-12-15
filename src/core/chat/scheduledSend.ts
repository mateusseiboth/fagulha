/** Envio agendado: opções prontas de horário e como a data aparece na tela. Puro. */
import { inMinutes, tomorrowAt, type ReminderOption } from "@core/chat/reminders";

const DAY_MS = 24 * 60 * 60 * 1000;
const MONDAY = 1;

/** Próxima segunda (hoje sendo segunda, a da semana que vem). */
const nextMondayAt = (hour: number) => (now: Date) => {
  const days = (MONDAY - now.getDay() + 7) % 7 || 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, 0).getTime();
};

export const SCHEDULE_OPTIONS: readonly ReminderOption[] = [
  { id: "1h", label: "Em 1 hora", dueAt: inMinutes(60) },
  { id: "3h", label: "Em 3 horas", dueAt: inMinutes(180) },
  { id: "tomorrow", label: "Amanhã às 8h", dueAt: tomorrowAt(8) },
  { id: "monday", label: "Segunda às 8h", dueAt: nextMondayAt(8) },
];

const startOfDay = (time: number) => {
  const day = new Date(time);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
};

const timeOf = (dueAt: number) =>
  new Date(dueAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

const dateOf = (dueAt: number) =>
  new Date(dueAt).toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });

const DAY_LABELS: Record<number, string> = { 0: "hoje", 1: "amanhã" };

/** "hoje às 14:30", "amanhã às 08:00", "seg., 21/12 às 08:00". */
export const formatDueAt = (dueAt: number, now: number) => {
  const days = Math.round((startOfDay(dueAt) - startOfDay(now)) / DAY_MS);
  return `${DAY_LABELS[days] ?? dateOf(dueAt)} às ${timeOf(dueAt)}`;
};

/** Valor do `<input type="datetime-local">` (hora local). Inválido: `NaN`. */
export const parseLocalDateTime = (value: string) => new Date(value).getTime();

/** Valor inicial do campo de data e hora: daqui a uma hora, no minuto cheio. */
export const toLocalDateTimeValue = (time: number) => {
  const local = new Date(time - new Date(time).getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};

export const isFutureDue = (dueAt: number, now: number) => Number.isFinite(dueAt) && dueAt > now;
