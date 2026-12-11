/**
 * Arquivos por SI + IBB, composto na sessão XMPP.
 *
 * Envio: oferta para cada recurso conectado do contato, na ordem, até um aceitar. Arquivo não
 * passa pelo servidor sem HTTP Upload, então o contato PRECISA estar conectado.
 * Recebimento: a oferta fica pendurada até o usuário (ou a regra de aceite automático) decidir;
 * só a oferta aceita pode abrir sessão IBB.
 */
import { xml, type Element } from "@xmpp/xml";
import { createIbbReceiver, type IbbResult } from "@core/transfer/ibbReceiver";
import { sendViaIbb } from "@core/transfer/ibbSender";
import { NS } from "@core/xmpp/namespaces";
import {
  buildSiAccept,
  buildSiOffer,
  IBB_NS,
  parseIbb,
  parseSiAcceptedMethod,
  parseSiOffer,
  SI_NS,
  type FileOffer,
} from "@core/xmpp/stanzas/fileTransfer";

/** Devolve o filho do IQ de resposta, um `<error>`, ou `true` para resultado vazio. */
export type IqSetHandler = (iq: Element) => Promise<Element | true>;

export interface FileTransferConnection {
  request(element: Element, timeoutMs?: number): Promise<Element>;
  onIqSet?(ns: string, name: string, handler: IqSetHandler): void;
}

export interface FileTransferSink {
  onFileOffer?(offer: FileOffer): void;
  onFileProgress?(sid: string, bytes: number): void;
  onFileReceived?(sid: string, bytes: Uint8Array): void;
}

export class RecipientOfflineError extends Error {
  constructor() {
    super("O contato precisa estar conectado para receber arquivos.");
    this.name = new.target.name;
  }
}

export class FileDeclinedError extends Error {
  constructor() {
    super("O contato recusou o arquivo.");
    this.name = new.target.name;
  }
}

/** Sem resposta do usuário nesse tempo, a oferta é recusada (o remetente não fica esperando para sempre). */
const OFFER_TIMEOUT_MS = 2 * 60_000;

/**
 * Quanto o envio espera o outro lado aceitar. O Spark só responde à oferta quando a pessoa
 * clica em Aceitar (ele mesmo espera 30 min); o padrão de 30 s do xmpp.js desistia antes.
 */
export const OFFER_REQUEST_TIMEOUT_MS = 15 * 60_000;

const stanzaError = (type: string, condition: string) =>
  xml("error", { type }, xml(condition, { xmlns: NS.STANZAS }));

const IBB_ERRORS: Record<Exclude<IbbResult, "ok">, Element> = {
  "not-acceptable": stanzaError("cancel", "not-acceptable"),
  "item-not-found": stanzaError("cancel", "item-not-found"),
  "unexpected-request": stanzaError("cancel", "unexpected-request"),
};

const toIqReply = (result: IbbResult): Element | true =>
  result === "ok" ? true : IBB_ERRORS[result];

export const createFileTransfers = ({
  connection,
  sink,
  resourcesOf,
  newId,
}: {
  connection: FileTransferConnection;
  sink: FileTransferSink;
  resourcesOf: (jid: string) => readonly string[];
  newId: () => string;
}) => {
  const decisions = new Map<string, (accept: boolean) => void>();
  const offers = new Map<string, FileOffer>();

  const receiver = createIbbReceiver({
    onComplete: (sid, bytes) => sink.onFileReceived?.(sid, bytes),
    onProgress: (sid, bytes) => sink.onFileProgress?.(sid, bytes),
  });

  const waitDecision = (sid: string) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), OFFER_TIMEOUT_MS);
      decisions.set(sid, (accept) => {
        clearTimeout(timer);
        resolve(accept);
      });
    });

  const onOffer: IqSetHandler = async (iq) => {
    const offer = parseSiOffer(iq);
    if (!offer) return stanzaError("modify", "bad-request");
    if (!offer.supportsIbb) return stanzaError("cancel", "not-acceptable");
    const { supportsIbb: _ibb, ...data } = offer;
    offers.set(offer.sid, data);
    // Registra quem espera a decisão ANTES de avisar: o aceite automático responde na hora,
    // de dentro do aviso, e antes caía no vazio (a oferta ficava pendurada até o remetente desistir).
    const decision = waitDecision(offer.sid);
    sink.onFileOffer?.(data);
    const accepted = await decision;
    decisions.delete(offer.sid);
    if (!accepted) return stanzaError("cancel", "forbidden");
    receiver.expect({ sid: offer.sid, from: offer.from, size: offer.size });
    return buildSiAccept();
  };

  const onIbb: IqSetHandler = async (iq) => {
    const packet = parseIbb(iq);
    if (!packet) return stanzaError("modify", "bad-request");
    return toIqReply(receiver.handle(packet));
  };

  connection.onIqSet?.(SI_NS, "si", onOffer);
  ["open", "data", "close"].forEach((name) => connection.onIqSet?.(IBB_NS, name, onIbb));

  const respondToOffer = (sid: string, accept: boolean) => decisions.get(sid)?.(accept);

  const offerTo = async (
    to: string,
    file: { sid: string; name: string; mime: string; size: number },
  ) => {
    const reply = await connection.request(
      buildSiOffer({ id: newId(), to, ...file }),
      OFFER_REQUEST_TIMEOUT_MS,
    );
    if (parseSiAcceptedMethod(reply) !== IBB_NS) throw new FileDeclinedError();
    return to;
  };

  /** Tenta cada recurso conectado; o primeiro que aceitar recebe. */
  const negotiate = async (
    targets: readonly string[],
    file: { sid: string; name: string; mime: string; size: number },
  ) => {
    let lastError: unknown = new FileDeclinedError();
    for (const to of targets) {
      try {
        return await offerTo(to, file);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  };

  const sendFile = async ({
    conversationId,
    name,
    mime,
    bytes,
    onProgress,
  }: {
    conversationId: string;
    name: string;
    mime: string;
    bytes: Uint8Array;
    onProgress?: (sent: number) => void;
  }) => {
    const targets = resourcesOf(conversationId);
    if (targets.length === 0) throw new RecipientOfflineError();
    const sid = newId();
    const to = await negotiate(targets, { sid, name, mime, size: bytes.length });
    await sendViaIbb(connection, { to, sid, bytes, ...(onProgress ? { onProgress } : {}) });
    return { sid, to };
  };

  return { sendFile, respondToOffer, offerOf: (sid: string) => offers.get(sid) };
};
