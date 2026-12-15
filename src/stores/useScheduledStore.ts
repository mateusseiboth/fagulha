/**
 * Mensagens agendadas, guardadas neste computador. Cada uma sai pela conta que agendou: outra conta
 * entrando no mesmo computador não envia o que não é dela.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { lightContent } from "@core/chat/conversationReducer";
import { splitDue } from "@core/chat/reminders";
import type { MessageContent } from "@core/dino/dinoContent";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

export interface ScheduledMessage {
  id: string;
  account: string;
  conversationId: string;
  kind: ConversationKind;
  content: MessageContent;
  replyTo?: ChatMessage;
  dueAt: number;
}

export type NewScheduledMessage = Omit<ScheduledMessage, "id">;

interface ScheduledStore {
  scheduled: ScheduledMessage[];
  schedule(item: NewScheduledMessage): void;
  /** Tira da fila e devolve (para enviar agora ou voltar ao campo de texto). */
  take(id: string): ScheduledMessage | undefined;
  /** Tira e devolve as da conta que já venceram. */
  takeDue(account: string, now: number): ScheduledMessage[];
  /** Envio que falhou volta para a fila e tenta de novo. */
  restore(item: ScheduledMessage): void;
}

const byDueAt = (items: ScheduledMessage[]) => items.toSorted((a, b) => a.dueAt - b.dueAt);

export const useScheduledStore = create<ScheduledStore>()(
  persist(
    (set, get) => ({
      scheduled: [],
      schedule: ({ replyTo, ...item }) =>
        set((s) => ({
          scheduled: byDueAt([
            ...s.scheduled,
            {
              ...item,
              ...(replyTo ? { replyTo: lightContent(replyTo) } : {}),
              id: crypto.randomUUID(),
            },
          ]),
        })),
      take: (id) => {
        const item = get().scheduled.find((s) => s.id === id);
        if (item) set((s) => ({ scheduled: s.scheduled.filter((other) => other.id !== id) }));
        return item;
      },
      takeDue: (account, now) => {
        const mine = get().scheduled.filter((s) => s.account === account);
        const { due } = splitDue(mine, now);
        if (due.length === 0) return [];
        const dueIds = new Set(due.map((item) => item.id));
        set((s) => ({ scheduled: s.scheduled.filter((item) => !dueIds.has(item.id)) }));
        return due;
      },
      restore: (item) => set((s) => ({ scheduled: byDueAt([...s.scheduled, item]) })),
    }),
    { name: "fagulha.scheduled" },
  ),
);

const NO_SCHEDULED: ScheduledMessage[] = [];

export const useScheduledFor = (conversationId: string) => {
  const scheduled = useScheduledStore((s) => s.scheduled);
  return scheduled.some((s) => s.conversationId === conversationId)
    ? scheduled.filter((s) => s.conversationId === conversationId)
    : NO_SCHEDULED;
};
