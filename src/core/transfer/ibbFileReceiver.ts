/**
 * Recebimento por IBB direto para o disco: as mesmas regras de `ibbReceiver` (só a oferta aceita,
 * do mesmo remetente, `seq` em ordem, sem passar do tamanho), mas os blocos vão para o arquivo em
 * lotes, numa fila por sessão (a ordem de gravação é a ordem de chegada).
 *
 * `close` antes do tamanho anunciado é interrupção (o outro lado cancelou): o pedaço é apagado.
 */
import type { IbbResult } from "@core/transfer/ibbReceiver";
import type { IncomingFileStore } from "@core/transfer/transferNative";
import type { IbbPacket } from "@core/xmpp/stanzas/fileTransfer";

interface Session {
  from: string;
  name: string;
  size: number;
  received: number;
  nextSeq: number;
  open: boolean;
  failed: boolean;
  buffer: Uint8Array[];
  buffered: number;
  queue: Promise<void>;
}

const SEQ_WRAP = 65536;
/** 256 KB por gravação: um `invoke` a cada 64 blocos de 4 KB. */
const FLUSH_BYTES = 256 * 1024;

export const INTERRUPTED_MESSAGE = "A transferência foi interrompida.";

const join = (chunks: Uint8Array[], size: number) => {
  const out = new Uint8Array(size);
  chunks.reduce((offset, chunk) => (out.set(chunk, offset), offset + chunk.length), 0);
  return out;
};

export const createIbbFileReceiver = ({
  store,
  onProgress,
  onComplete,
  onFailed,
  flushBytes = FLUSH_BYTES,
}: {
  store: IncomingFileStore;
  onProgress: (sid: string, received: number) => void;
  onComplete: (sid: string, path: string) => void;
  onFailed: (sid: string, message: string) => void;
  flushBytes?: number;
}) => {
  const sessions = new Map<string, Session>();

  const enqueue = (sid: string, session: Session, op: () => Promise<void>) => {
    session.queue = session.queue
      .then(() => (session.failed ? undefined : op()))
      .catch(() => {
        session.failed = true;
      });
    return session.queue.then(() => sid);
  };

  const flush = (sid: string, session: Session) => {
    if (session.buffered === 0) return;
    const bytes = join(session.buffer, session.buffered);
    session.buffer = [];
    session.buffered = 0;
    void enqueue(sid, session, () => store.append(sid, bytes));
  };

  const abort = (sid: string, session: Session, message?: string) => {
    sessions.delete(sid);
    session.queue = session.queue.then(() => store.abort(sid)).catch(() => undefined);
    if (message) void session.queue.then(() => onFailed(sid, message));
  };

  const finish = (sid: string, session: Session) => {
    sessions.delete(sid);
    flush(sid, session);
    session.queue = session.queue.then(async () => {
      if (session.failed) {
        await store.abort(sid).catch(() => undefined);
        return onFailed(sid, "Não foi possível gravar o arquivo.");
      }
      onComplete(sid, await store.finish(sid));
    });
    session.queue.catch((error: Error) => onFailed(sid, error.message));
  };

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
        void enqueue(p.sid, session, () => store.create(p.sid, session.name));
        return "ok";
      },
      data: (p) => {
        const session = owned(p);
        if (!session?.open) return "item-not-found";
        if (p.seq !== session.nextSeq) {
          abort(p.sid, session, INTERRUPTED_MESSAGE);
          return "unexpected-request";
        }
        if (session.failed || session.received + p.data.length > session.size) {
          abort(p.sid, session, INTERRUPTED_MESSAGE);
          return "not-acceptable";
        }
        session.buffer.push(p.data);
        session.buffered += p.data.length;
        session.received += p.data.length;
        session.nextSeq = (session.nextSeq + 1) % SEQ_WRAP;
        if (session.buffered >= flushBytes) flush(p.sid, session);
        onProgress(p.sid, session.received);
        return "ok";
      },
      close: (p) => {
        const session = owned(p);
        if (!session) return "item-not-found";
        if (session.received < session.size) {
          abort(p.sid, session, INTERRUPTED_MESSAGE);
          return "ok";
        }
        finish(p.sid, session);
        return "ok";
      },
    };

  return {
    /** Registra a oferta que o usuário aceitou: só ela pode abrir sessão. */
    expect: ({
      sid,
      from,
      size,
      name,
    }: {
      sid: string;
      from: string;
      size: number;
      name: string;
    }) =>
      void sessions.set(sid, {
        from,
        name,
        size,
        received: 0,
        nextSeq: 0,
        open: false,
        failed: false,
        buffer: [],
        buffered: 0,
        queue: Promise.resolve(),
      }),
    /** Esquece a sessão; se ela já tinha aberto, apaga o pedaço. Devolve se havia sessão aberta. */
    cancel: (sid: string) => {
      const session = sessions.get(sid);
      if (!session) return false;
      sessions.delete(sid);
      if (session.open) abort(sid, session);
      return session.open;
    },
    peerOf: (sid: string) => sessions.get(sid)?.from,
    handle: (packet: IbbPacket): IbbResult =>
      (HANDLERS[packet.kind] as (p: IbbPacket) => IbbResult)(packet),
  };
};
