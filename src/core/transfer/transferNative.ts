/**
 * O que a página pede ao Rust numa transferência. Todo TCP (servidor e cliente SOCKS5, servidor e
 * cliente HTTP do modo nativo), a leitura do arquivo e a gravação no destino ficam lá: a página só
 * conhece caminho, nome, tamanho e progresso. Nos testes e no navegador entra outra implementação.
 */
import type { Streamhost } from "@core/xmpp/stanzas/bytestreams";

/** Arquivo a enviar. `path` existe quando ele está no disco (o Rust lê direto de lá). */
export interface FileSource {
  size: number;
  path?: string;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export interface LocalEndpoint {
  port: number;
  /** IPv4 de todas as interfaces, menos loopback. */
  addresses: string[];
  /** O IP que a máquina usa para chegar ao servidor XMPP: o mais provável de o outro lado alcançar. */
  preferred?: string;
}

/** Download do modo nativo que ficou pela metade (conexão caiu ou o app fechou). */
export interface PendingDownload {
  id: string;
  offerId: string;
  from: string;
  name: string;
  size: number;
  mime: string;
  url: string;
  token: string;
}

export interface TransferNative {
  /** SOCKS5, quem envia: escuta numa porta aleatória e só aceita o DST.ADDR `hash`. */
  listen(req: { id: string; path: string; hash: string }): Promise<LocalEndpoint>;
  /** SOCKS5 cliente: conecta ao primeiro streamhost que responder, na ordem. Devolve o índice. */
  connect(req: { id: string; hosts: readonly Streamhost[]; hash: string }): Promise<number>;
  /** Manda o arquivo pelo socket da sessão (aceito na porta ou conectado no proxy). */
  send(req: { id: string; onProgress(bytes: number): void }): Promise<void>;
  /** Recebe pelo socket da sessão direto para Downloads/Fagulha. Devolve o caminho. */
  receive(req: {
    id: string;
    name: string;
    size: number;
    onProgress(bytes: number): void;
  }): Promise<string>;
  /** Encerra sockets, servidor e download da transferência; apaga o parcial de quem recebe. */
  cancel(id: string): Promise<void>;
  /** Modo nativo, quem envia: servidor HTTP só com estes arquivos, protegido pelo token. */
  serve(req: {
    offerId: string;
    token: string;
    files: ReadonlyArray<{ id: string; path: string }>;
    onProgress(fileId: string, bytes: number): void;
  }): Promise<LocalEndpoint>;
  /** Primeira URL que respondeu com o token certo. */
  probe(req: { urls: readonly string[]; token: string }): Promise<string>;
  /** Baixa em pedaços paralelos com retomada e confere o sha256. Devolve o caminho final. */
  download(req: PendingDownload & { onProgress(bytes: number): void }): Promise<string>;
  /** Downloads do modo nativo que ficaram pela metade de uma sessão anterior. */
  pendingDownloads(): Promise<PendingDownload[]>;
}

/** Recebimento por IBB: os blocos vão para um arquivo no disco, não para a memória. */
export interface IncomingFileStore {
  create(id: string, name: string): Promise<void>;
  append(id: string, bytes: Uint8Array): Promise<void>;
  finish(id: string): Promise<string>;
  abort(id: string): Promise<void>;
}

export class NativeUnavailableError extends Error {
  constructor() {
    super("Transferência direta indisponível aqui.");
    this.name = new.target.name;
  }
}

const unavailable = async (): Promise<never> => {
  throw new NativeUnavailableError();
};

/** Sem Rust (testes antigos, navegador): só IBB. */
export const UNAVAILABLE_NATIVE: TransferNative = {
  listen: unavailable,
  connect: unavailable,
  send: unavailable,
  receive: unavailable,
  cancel: async () => {},
  serve: unavailable,
  probe: unavailable,
  download: unavailable,
  pendingDownloads: async () => [],
};
