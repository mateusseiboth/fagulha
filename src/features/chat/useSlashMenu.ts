import { useState, type KeyboardEvent, type RefObject, type SyntheticEvent } from "react";
import {
  applySlashCommand,
  filterSlashCommands,
  findSlashQuery,
  wrapSelection,
  type SlashCommand,
  type TextEdit,
} from "@core/chat/slashCommands";

/** Ctrl+B e Ctrl+I envolvem a seleção, como em qualquer editor. */
const FORMAT_SHORTCUTS: Record<string, string> = { b: "**", i: "*" };

interface Options {
  text: string;
  setText: (text: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}

/**
 * Menu do "/" no campo de mensagem: abre ao digitar "/" no começo da linha ou depois de espaço,
 * filtra pelo que vem depois e insere o markdown escolhido.
 */
export const useSlashMenu = ({ text, setText, textareaRef }: Options) => {
  const [caret, setCaret] = useState(0);
  const [cursor, setCursor] = useState({ key: "", index: 0 });
  const [dismissedKey, setDismissedKey] = useState<string>();

  const slash = findSlashQuery(text, caret);
  const key = slash ? `${slash.start}:${slash.query}` : "";
  const items = slash ? filterSlashCommands(slash.query) : [];
  const open = !!slash && items.length > 0 && dismissedKey !== key;
  const activeIndex = cursor.key === key ? Math.min(cursor.index, items.length - 1) : 0;

  const applyEdit = (edit: TextEdit) => {
    setText(edit.text);
    setCaret(edit.selectionEnd);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(edit.selectionStart, edit.selectionEnd);
    });
  };

  const pick = (command: SlashCommand) => {
    if (!slash) return;
    const edit = applySlashCommand(text, slash, command);
    // Efeito ("/party") continua parecendo um comando: sem isto o menu reabriria em cima dele.
    setDismissedKey(`${slash.start}:${edit.text.slice(slash.start + 1, edit.selectionEnd)}`);
    applyEdit(edit);
  };

  const move = (step: number) =>
    setCursor({ key, index: (activeIndex + step + items.length) % items.length });

  const MENU_KEYS: Record<string, () => void> = {
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1),
    Enter: () => items[activeIndex] && pick(items[activeIndex]),
    Tab: () => items[activeIndex] && pick(items[activeIndex]),
    Escape: () => setDismissedKey(key),
  };

  const applyShortcut = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const marker = FORMAT_SHORTCUTS[event.key.toLowerCase()];
    if (!marker || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey)
      return false;
    const el = event.currentTarget;
    applyEdit(wrapSelection(text, el.selectionStart, el.selectionEnd, marker));
    return true;
  };

  /** true quando a tecla foi usada aqui (o campo não deve enviar nem fazer mais nada com ela). */
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const action = open && !event.shiftKey ? MENU_KEYS[event.key] : undefined;
    action?.();
    const handled = !!action || applyShortcut(event);
    if (handled) event.preventDefault();
    return handled;
  };

  const onSelect = (event: SyntheticEvent<HTMLTextAreaElement>) =>
    setCaret(event.currentTarget.selectionEnd);

  const hover = (index: number) => setCursor({ key, index });

  return { open, items, activeIndex, pick, hover, onKeyDown, onSelect };
};
