/**
 * Recebimento por IBB: só aceita sessão que o usuário aceitou antes (pela oferta SI), do mesmo
 * remetente, com `seq` em ordem e sem passar do tamanho anunciado. A resposta é a condição de
 * erro XMPP que vai no IQ (ou "ok").
 */
import type { IbbPacket } from "@core/xmpp/stanzas/fileTransfer";

export type IbbResult = "ok" | "not-acceptable" | "item-not-found" | "unexpected-request";

interface Session {
  from: string;
  size: number;
  received: number;
  nextSeq: number;
  open: boolean;
  chunks: Uint8Array[];
}

const SEQ_WRAP = 65536;

const join = (chunks: Uint8Array[], size: number) => {
  const out = new Uint8Array(size);
  chunks.reduce((offset, chunk) => (out.set(chunk, offset), offset + chunk.length), 0);
  return out;
};

export const createIbbReceiver = ({
  onComplete,
  onProgress,
}: {
  onComplete: (sid: string, bytes: Uint8Array) => void;
  onProgress: (sid: string, received: number) => void;
}) => {
  const sessions = new Map<string, Session>();

  const owned = (packet: IbbPacket) => {
    const session = sessions.get(packet.sid);
    return session && session.from === packet.from ? session : undefined;
  };

  const HANDLERS: { [K in IbbPacket["kind"]]: (p: Extract<IbbPacket, { kind: K }>) => IbbResult } =
    {
      open: (p) => {
        const session = owned(p);
        if (!session) return "not-acceptable";
        session.open = true;
        return "ok";
      },
      data: (p) => {
        const session = owned(p);
        if (!session?.open) return "item-not-found";
        if (p.seq !== session.nextSeq) {
          sessions.delete(p.sid);
          return "unexpected-request";
        }
        if (session.received + p.data.length > session.size) {
          sessions.delete(p.sid);
          return "not-acceptable";
        }
        session.chunks.push(p.data);
        session.received += p.data.length;
        session.nextSeq = (session.nextSeq + 1) % SEQ_WRAP;
        onProgress(p.sid, session.received);
        return "ok";
      },
      close: (p) => {
        const session = owned(p);
        if (!session) return "item-not-found";
        sessions.delete(p.sid);
        onComplete(p.sid, join(session.chunks, session.received));
        return "ok";
      },
    };

  return {
    /** Registra a oferta que o usuário aceitou: só ela pode abrir sessão. */
    expect: ({ sid, from, size }: { sid: string; from: string; size: number }) =>
      void sessions.set(sid, { from, size, received: 0, nextSeq: 0, open: false, chunks: [] }),
    cancel: (sid: string) => void sessions.delete(sid),
    handle: (packet: IbbPacket): IbbResult =>
      (HANDLERS[packet.kind] as (p: IbbPacket) => IbbResult)(packet),
  };
};
