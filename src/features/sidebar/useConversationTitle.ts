import { localOf } from "@core/xmpp/jid";
import { useChatStore } from "@stores/useChatStore";

/** Nome de exibição: o do roster, o do favorito da sala, ou a parte antes do @. */
export const useConversationTitle = (id: string) =>
  useChatStore(
    (s) =>
      s.roster.find((c) => c.jid === id)?.name ??
      s.bookmarks.find((b) => b.room === id)?.name ??
      localOf(id),
  );

export const matchesSearch = (search: string, ...fields: Array<string | undefined>) => {
  const term = search.trim().toLocaleLowerCase("pt-BR");
  return !term || fields.some((f) => f?.toLocaleLowerCase("pt-BR").includes(term));
};
