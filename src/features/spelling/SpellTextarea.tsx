import { BookPlus } from "lucide-react";
import {
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
  type TextareaHTMLAttributes,
} from "react";
import { accentFixOf, markMisspelled, typedWordBefore } from "@core/chat/spelling";
import { ContextMenu, type MenuItem } from "@components/ui/ContextMenu";
import { cn } from "@lib/cn";
import { useSettingsStore } from "@stores/useSettingsStore";
import { checkWords, suggestionsOf, useSpelling } from "@features/spelling/useSpelling";

type NativeProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">;

/** Última acentuação automática: Backspace logo depois desfaz, como no celular. */
interface LastFix {
  start: number;
  original: string;
  fixed: string;
  text: string;
  caret: number;
}

interface WrongWordMenu {
  word: string;
  start: number;
  position: { x: number; y: number };
}

const isInside = (rect: DOMRect, x: number, y: number) =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

/** Palavra sublinhada sob o clique: o sublinhado fica numa camada por baixo do campo. */
const wrongWordAt = (overlay: HTMLElement | null, x: number, y: number) => {
  const spans = [...(overlay?.querySelectorAll<HTMLElement>("[data-start]") ?? [])];
  const span = spans.find((s) => [...s.getClientRects()].some((r) => isInside(r, x, y)));
  if (!span) return undefined;
  return { word: span.textContent ?? "", start: Number(span.dataset.start) };
};

const replaceAt = (text: string, start: number, length: number, insert: string) =>
  text.slice(0, start) + insert + text.slice(start + length);

/**
 * Campo de texto com o corretor do Fagulha: sublinha as palavras erradas, acentua sozinho quando
 * só existe uma forma acentuada ("nao" vira "não") e mostra sugestões no botão direito.
 */
export const SpellTextarea = ({
  value,
  onValueChange,
  className,
  wrapperClassName,
  onKeyDown,
  onScroll,
  ref,
  ...props
}: NativeProps & {
  value: string;
  onValueChange: (text: string) => void;
  wrapperClassName?: string;
  ref?: Ref<HTMLTextAreaElement | null>;
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const lastFix = useRef<LastFix | undefined>(undefined);
  const kept = useRef(new Set<string>());
  const [menu, setMenu] = useState<WrongWordMenu>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const addWord = useSettingsStore((s) => s.addSpellingWord);
  const wrong = useSpelling(value);
  const segments = useMemo(() => markMisspelled(value, wrong), [value, wrong]);
  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(
    ref,
    () => textareaRef.current,
    [],
  );

  const placeCaret = (caret: number) =>
    requestAnimationFrame(() => textareaRef.current?.setSelectionRange(caret, caret));

  const autoCorrect = async (previous: string, next: string, caret: number) => {
    const typed = typedWordBefore(previous, next, caret);
    if (!typed || kept.current.has(typed.word)) return;
    const [wrongWord] = await checkWords([typed.word]);
    const fixed = wrongWord ? accentFixOf(wrongWord, suggestionsOf(wrongWord)) : undefined;
    const el = textareaRef.current;
    if (!fixed || !el || el.value.slice(typed.start, typed.end) !== typed.word) return;
    const text = replaceAt(el.value, typed.start, typed.word.length, fixed);
    const at = el.selectionStart + fixed.length - typed.word.length;
    lastFix.current = { start: typed.start, original: typed.word, fixed, text, caret: at };
    onValueChange(text);
    placeCaret(at);
  };

  const undoFix = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const fix = lastFix.current;
    const el = event.currentTarget;
    lastFix.current = undefined;
    if (event.key !== "Backspace" || !fix || el.value !== fix.text) return;
    if (el.selectionStart !== fix.caret || el.selectionEnd !== fix.caret) return;
    event.preventDefault();
    kept.current.add(fix.original);
    onValueChange(replaceAt(el.value, fix.start, fix.fixed.length, fix.original));
    placeCaret(fix.caret - fix.fixed.length + fix.original.length);
  };

  const openSuggestions = (event: MouseEvent<HTMLTextAreaElement>) => {
    const found = wrongWordAt(overlayRef.current, event.clientX, event.clientY);
    if (!found) return;
    event.preventDefault();
    setMenu({ ...found, position: { x: event.clientX, y: event.clientY } });
  };

  const menuItems = (target: WrongWordMenu): MenuItem[] => {
    const suggestions = suggestionsOf(target.word);
    const replace = (suggestion: string) => {
      onValueChange(replaceAt(value, target.start, target.word.length, suggestion));
      textareaRef.current?.focus();
      placeCaret(target.start + suggestion.length);
    };
    return [
      ...(suggestions.length > 0
        ? suggestions.map((s) => ({ label: s, onSelect: () => replace(s) }))
        : [{ label: "Sem sugestões", onSelect: () => {}, disabled: true }]),
      {
        label: "Adicionar ao dicionário",
        icon: <BookPlus className="size-4" />,
        onSelect: () => addWord(target.word),
      },
    ];
  };

  return (
    <div className={cn("relative min-w-0", wrapperClassName)}>
      <div
        ref={overlayRef}
        aria-hidden
        className={cn(
          className,
          "pointer-events-none absolute inset-0 overflow-hidden break-words whitespace-pre-wrap text-transparent",
        )}
      >
        {segments.map((segment) =>
          segment.wrong ? (
            <span
              key={segment.start}
              data-start={segment.start}
              className="underline decoration-red-500 decoration-wavy underline-offset-[3px]"
            >
              {segment.text}
            </span>
          ) : (
            <span key={segment.start}>{segment.text}</span>
          ),
        )}
        {"​"}
      </div>
      <textarea
        {...props}
        ref={textareaRef}
        value={value}
        spellCheck={false}
        lang="pt-BR"
        onChange={(e) => {
          const previous = value;
          onValueChange(e.target.value);
          void autoCorrect(previous, e.target.value, e.target.selectionStart);
        }}
        onKeyDown={(e) => {
          undoFix(e);
          if (!e.defaultPrevented) onKeyDown?.(e);
        }}
        onScroll={(e) => {
          if (overlayRef.current) overlayRef.current.scrollTop = e.currentTarget.scrollTop;
          onScroll?.(e);
        }}
        onContextMenu={openSuggestions}
        className={cn(className, "relative block w-full")}
      />
      {menu ? (
        <ContextMenu items={menuItems(menu)} position={menu.position} onClose={closeMenu} />
      ) : null}
    </div>
  );
};
