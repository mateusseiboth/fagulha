import {
  BellRing,
  ListChecks,
  MoreHorizontal,
  SmilePlus,
  Star,
  StarOff,
  Trash2,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { isRetractable, myEmojis, QUICK_REACTIONS, toggleEmoji } from "@core/chat/messageReactions";
import { REMINDER_OPTIONS } from "@core/chat/reminders";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { Button } from "@components/ui/Button";
import { ContextMenu, type MenuItem } from "@components/ui/ContextMenu";
import { Dialog } from "@components/ui/Dialog";
import { cn } from "@lib/cn";
import { useDismiss } from "@hooks/useDismiss";
import { useChatStore } from "@stores/useChatStore";
import { useIsSaved, useSavedStore } from "@stores/useSavedStore";
import { useForwardStore } from "@stores/useForwardStore";
import { useReactToMessage, useRetractMessage } from "@features/chat/useSendMessage";

const ACTION_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-full text-ink-500 hover:bg-ink-800 hover:text-ink-100";

const NO_REACTIONS = {};

/** Atalhos de emoji em cima da mensagem. */
const ReactPicker = ({ message, onClose }: { message: ChatMessage; onClose: () => void }) => {
  const byMessage = useChatStore((s) => s.reactions[message.conversationId] ?? NO_REACTIONS);
  const react = useReactToMessage();
  const mine = myEmojis({ [message.conversationId]: byMessage }, message);

  return (
    <div className="absolute bottom-9 z-30 flex animate-pop-in gap-1 rounded-full border border-ink-700 bg-ink-850 p-1 shadow-xl">
      {QUICK_REACTIONS.map((emoji) => (
        <button
          key={emoji}
          onClick={() => {
            onClose();
            react.mutate({ message, emojis: toggleEmoji(mine, emoji) });
          }}
          className="flex size-8 items-center justify-center rounded-full text-lg hover:scale-125 hover:bg-ink-750"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
};

const RetractDialog = ({ message, onClose }: { message: ChatMessage; onClose: () => void }) => {
  const retract = useRetractMessage();
  return (
    <Dialog open onClose={onClose} title="Apagar mensagem">
      <p className="text-sm text-ink-300">A mensagem será apagada para todos da conversa.</p>
      <p className="mt-1 text-xs text-ink-500">Quem usa o Spark continua vendo a mensagem.</p>
      {retract.error ? (
        <p className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {retract.error.message}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          variant="danger"
          disabled={retract.isPending}
          onClick={() => retract.mutate(message, { onSuccess: onClose })}
        >
          Apagar
        </Button>
      </div>
    </Dialog>
  );
};

const useMenuItems = (message: ChatMessage, onRetract: () => void): MenuItem[] => {
  const saved = useIsSaved(message);
  const toggleSaved = useSavedStore((s) => s.toggleSaved);
  const addReminder = useSavedStore((s) => s.addReminder);
  return [
    {
      label: saved ? "Tirar das salvas" : "Salvar mensagem",
      icon: saved ? <StarOff className="size-4" /> : <Star className="size-4" />,
      onSelect: () => toggleSaved(message),
    },
    {
      label: "Selecionar mensagens",
      icon: <ListChecks className="size-4" />,
      onSelect: () => useForwardStore.getState().start(message.conversationId, message.id),
    },
    ...REMINDER_OPTIONS.map((option) => ({
      label: `Lembrar ${option.label.toLocaleLowerCase("pt-BR")}`,
      icon: <BellRing className="size-4" />,
      onSelect: () => addReminder(message, option.dueAt(new Date())),
    })),
    ...(isRetractable(message)
      ? [
          {
            label: "Apagar para todos",
            icon: <Trash2 className="size-4" />,
            danger: true,
            onSelect: onRetract,
          },
        ]
      : []),
  ];
};

/** Reagir e o menu de três pontos (salvar, lembrete, apagar) ao passar o mouse na mensagem. */
export const MessageMenu = ({ message }: { message: ChatMessage }) => {
  const [picking, setPicking] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [retracting, setRetracting] = useState(false);
  const closePicker = useCallback(() => setPicking(false), []);
  const pickerRef = useRef<HTMLDivElement>(null);
  useDismiss(pickerRef, closePicker, picking);
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const items = useMenuItems(message, () => setRetracting(true));

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center gap-0.5 self-center opacity-0 transition-opacity group-hover:opacity-100 has-[[data-open]]:opacity-100",
        retracting && "opacity-100",
      )}
    >
      <div ref={pickerRef} className="relative">
        <button
          onClick={() => setPicking((v) => !v)}
          title="Reagir"
          className={ACTION_BUTTON}
          {...(picking ? { "data-open": true } : {})}
        >
          <SmilePlus className="size-4" />
        </button>
        {picking ? <ReactPicker message={message} onClose={closePicker} /> : null}
      </div>
      <button
        onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}
        title="Mais"
        className={ACTION_BUTTON}
        {...(menu ? { "data-open": true } : {})}
      >
        <MoreHorizontal className="size-4" />
      </button>
      {menu ? <ContextMenu items={items} position={menu} onClose={closeMenu} /> : null}
      {retracting ? <RetractDialog message={message} onClose={() => setRetracting(false)} /> : null}
    </div>
  );
};
