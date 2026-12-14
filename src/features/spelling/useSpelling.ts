/**
 * Palavras erradas do texto, conferidas no dicionário do app (Rust). Cada palavra é conferida uma
 * vez só (cache); a palavra sendo digitada no fim do texto espera terminar.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { isCheckable, wordsOf } from "@core/chat/spelling";
import { platform } from "@lib/platform";
import { useChatStore } from "@stores/useChatStore";
import { useSettingsStore } from "@stores/useSettingsStore";

const DEBOUNCE_MS = 250;
const CACHE_LIMIT = 5000;

/** palavra → sugestões; `null` quando está certa. */
const cache = new Map<string, string[] | null>();

export const checkWords = async (words: readonly string[]) => {
  const missing = [...new Set(words)].filter((w) => !cache.has(w));
  if (cache.size > CACHE_LIMIT) cache.clear();
  if (missing.length > 0) {
    const wrong = await platform.spellCheck(missing);
    missing.forEach((w) => cache.set(w, wrong[w] ?? null));
  }
  return words.filter((w) => cache.get(w));
};

export const suggestionsOf = (word: string) => cache.get(word) ?? [];

const useDebounced = <T>(value: T) => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
};

/** Nomes dos contatos e as palavras que a pessoa acrescentou nunca ficam sublinhados. */
const useKnownWords = () => {
  const roster = useChatStore((s) => s.roster);
  const added = useSettingsStore((s) => s.spellingWords);
  return useMemo(
    () =>
      new Set([...added, ...roster.flatMap((c) => c.name.toLocaleLowerCase("pt-BR").split(/\s+/))]),
    [roster, added],
  );
};

const ENDS_WITH_WORD = /\p{L}$/u;

const candidatesOf = (text: string, known: ReadonlySet<string>) => {
  const words = wordsOf(text);
  // A última palavra ainda está sendo digitada: confere só depois do espaço ou da pontuação.
  const finished = ENDS_WITH_WORD.test(text) ? words.slice(0, -1) : words;
  return [
    ...new Set(
      finished
        .map((w) => w.word)
        .filter((w) => isCheckable(w) && !known.has(w.toLocaleLowerCase("pt-BR"))),
    ),
  ].toSorted();
};

const NO_WORDS: string[] = [];

export const useSpelling = (text: string) => {
  const known = useKnownWords();
  const settled = useDebounced(text);
  const candidates = useMemo(() => candidatesOf(settled, known), [settled, known]);
  const query = useQuery({
    queryKey: ["spelling", candidates],
    queryFn: () => checkWords(candidates),
    enabled: candidates.length > 0 && platform.name === "tauri",
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  const wrong = candidates.length > 0 ? (query.data ?? NO_WORDS) : NO_WORDS;
  return useMemo(() => new Set(wrong), [wrong]);
};
