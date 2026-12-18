import { ChevronDown, ChevronUp, History, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { searchMessages } from "@core/chat/search";
import type { ConversationKind } from "@core/encryption/encryptionPolicy";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { IconButton } from "@components/ui/Button";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";
import { useHistory } from "@features/chat/useHistory";

const NO_MESSAGES: ChatMessage[] = [];

/**
 * Busca no texto já decifrado das mensagens carregadas. O servidor não serve para isso: ele só
 * enxerga o corpo cifrado. "Mais antigas" puxa páginas do histórico para ampliar a busca.
 */
export const ConversationSearch = ({
  conversationId,
  kind,
}: {
  conversationId: string;
  kind: ConversationKind;
}) => {
  const [term, setTerm] = useState("");
  const [position, setPosition] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const messages = useChatStore((s) => s.messages[conversationId] ?? NO_MESSAGES);
  const close = useUiStore((s) => s.setSearchOpen);
  const focusMessage = useUiStore((s) => s.focusMessage);
  const history = useHistory(conversationId, kind);
  // Mais recente primeiro, como no WhatsApp: ↑ vai para as mais antigas.
  const results = useMemo(() => searchMessages(messages, term).toReversed(), [messages, term]);
  const current = Math.min(position, Math.max(results.length - 1, 0));

  useEffect(() => inputRef.current?.focus(), []);

  useEffect(() => focusMessage(results[current]), [results, current, focusMessage]);

  const step = (delta: 1 | -1) =>
    results.length > 0 &&
    setPosition((p) => (Math.min(p, results.length - 1) + delta + results.length) % results.length);

  return (
    <div className="flex shrink-0 animate-fade-in items-center gap-2 border-b border-ink-800 bg-ink-900/80 px-6 py-2 backdrop-blur">
      <Search className="size-4 text-ink-500" />
      <input
        ref={inputRef}
        value={term}
        onChange={(e) => {
          setTerm(e.target.value);
          setPosition(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") step(e.shiftKey ? -1 : 1);
          if (e.key !== "Escape") return;
          e.preventDefault();
          close(false);
        }}
        placeholder="Buscar nesta conversa"
        className="selectable h-8 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-500"
      />
      <span className="text-xs text-ink-500 tabular-nums">
        {term.trim() ? `${results.length === 0 ? 0 : current + 1} de ${results.length}` : ""}
      </span>
      <IconButton
        onClick={() => step(1)}
        disabled={results.length === 0}
        title="Mais antiga (Enter)"
      >
        <ChevronUp className="size-4" />
      </IconButton>
      <IconButton
        onClick={() => step(-1)}
        disabled={results.length === 0}
        title="Mais recente (Shift+Enter)"
      >
        <ChevronDown className="size-4" />
      </IconButton>
      {history.hasNextPage ? (
        <button
          onClick={() => void history.fetchNextPage()}
          disabled={history.isFetchingNextPage}
          className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-brand-300 hover:bg-ink-800"
        >
          <History className="size-3.5" />
          Mais antigas
        </button>
      ) : null}
      <IconButton onClick={() => close(false)} title="Fechar (Esc)">
        <X className="size-4" />
      </IconButton>
    </div>
  );
};
