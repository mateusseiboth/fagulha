/** Lembrete de mensagem: quando toca e quais já venceram. Puro. */
const MINUTE_MS = 60_000;

export interface ReminderOption {
  id: string;
  label: string;
  dueAt(now: Date): number;
}

export const inMinutes = (minutes: number) => (now: Date) => now.getTime() + minutes * MINUTE_MS;

export const tomorrowAt = (hour: number) => (now: Date) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, 0).getTime();

export const REMINDER_OPTIONS: readonly ReminderOption[] = [
  { id: "20min", label: "Em 20 minutos", dueAt: inMinutes(20) },
  { id: "1h", label: "Em 1 hora", dueAt: inMinutes(60) },
  { id: "3h", label: "Em 3 horas", dueAt: inMinutes(180) },
  { id: "tomorrow", label: "Amanhã às 9h", dueAt: tomorrowAt(9) },
];

export const splitDue = <T extends { dueAt: number }>(reminders: readonly T[], now: number) => ({
  due: reminders.filter((r) => r.dueAt <= now),
  pending: reminders.filter((r) => r.dueAt > now),
});
