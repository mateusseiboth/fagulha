/** Ficha do contato (vCard do servidor): nome, cargo, setor, e-mails e telefones. */
import { useQuery } from "@tanstack/react-query";
import { getSession } from "@features/xmpp/xmppRuntime";

const TEN_MINUTES = 10 * 60_000;

export const useContactInfo = (jid: string | undefined) =>
  useQuery({
    queryKey: ["contact-info", jid],
    queryFn: async () => {
      const session = getSession();
      if (!session || !jid) throw new Error("Sem conexão. Tente de novo em instantes.");
      return session.fetchContactInfo(jid);
    },
    enabled: !!jid,
    staleTime: TEN_MINUTES,
  });
