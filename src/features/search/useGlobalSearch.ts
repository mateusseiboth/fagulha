/** Busca em todas as conversas, no índice deste computador. Espera a pessoa parar de digitar. */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { planSearch } from "@core/search/messageIndex";
import { searchEverywhere } from "@features/search/messageIndexer";

const TYPING_PAUSE_MS = 250;
const RESULT_LIMIT = 200;

const useSettled = (value: string) => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), TYPING_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
};

export const useGlobalSearch = (term: string) => {
  const plan = planSearch(useSettled(term));
  return {
    plan,
    ...useQuery({
      queryKey: ["global-search", plan?.needle],
      queryFn: () => (plan ? searchEverywhere(plan, RESULT_LIMIT) : []),
      enabled: !!plan,
      placeholderData: keepPreviousData,
      // O índice muda a cada mensagem que chega: cada busca é feita de novo.
      staleTime: 0,
      gcTime: 0,
    }),
  };
};
