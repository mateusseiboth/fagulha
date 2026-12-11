/**
 * Ponte da transferência de arquivo com o Rust (`src-tauri/src/transfers.rs`). Progresso chega por
 * `Channel`. No navegador (desenvolvimento) não há socket: SOCKS5 e modo nativo ficam indisponíveis
 * e o IBB lê o arquivo da memória.
 */
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import type {
  FileSource,
  IncomingFileStore,
  LocalEndpoint,
  PendingDownload,
  TransferNative,
} from "@core/transfer/transferNative";

const channelOf = <T>(onMessage: (value: T) => void) => {
  const channel = new Channel<T>();
  channel.onmessage = onMessage;
  return channel;
};

const toEndpoint = (e: {
  port: number;
  addresses: string[];
  preferred: string | null;
}): LocalEndpoint => ({
  port: e.port,
  addresses: e.addresses,
  ...(e.preferred ? { preferred: e.preferred } : {}),
});

type RawEndpoint = Parameters<typeof toEndpoint>[0];

/** `routeHint`: host do servidor XMPP, para o Rust achar o IP que sai para a rede da empresa. */
const createTauriTransferNative = (routeHint: () => string | undefined): TransferNative => ({
  listen: async ({ id, path, hash }) =>
    toEndpoint(
      await invoke<RawEndpoint>("transfer_listen", {
        id,
        path,
        hash,
        routeHint: routeHint() ?? null,
      }),
    ),
  connect: ({ id, hosts, hash }) =>
    invoke<number>("transfer_connect", {
      id,
      hosts: hosts.map((h) => ({ host: h.host, port: h.port })),
      hash,
    }),
  send: ({ id, onProgress }) => invoke("transfer_send", { id, onProgress: channelOf(onProgress) }),
  receive: ({ id, name, size, onProgress }) =>
    invoke<string>("transfer_receive", { id, name, size, onProgress: channelOf(onProgress) }),
  cancel: (id) => invoke("transfer_cancel", { id }),
  serve: async ({ offerId, token, files, onProgress }) =>
    toEndpoint(
      await invoke<RawEndpoint>("transfer_serve", {
        offerId,
        token,
        files,
        routeHint: routeHint() ?? null,
        onProgress: channelOf<{ id: string; bytes: number }>((p) => onProgress(p.id, p.bytes)),
      }),
    ),
  probe: ({ urls, token }) => invoke<string>("transfer_probe", { urls, token }),
  download: ({ onProgress, ...spec }) =>
    invoke<string>("transfer_download", { spec, onProgress: channelOf(onProgress) }),
  pendingDownloads: () => invoke<PendingDownload[]>("transfer_pending"),
});

const tauriFileStore: IncomingFileStore = {
  create: (id, name) => invoke("incoming_create", { id, name }),
  append: (id, bytes) =>
    invoke("incoming_append", bytes, { headers: { "x-transfer-id": encodeURIComponent(id) } }),
  finish: (id) => invoke<string>("incoming_finish", { id }),
  abort: (id) => invoke("transfer_cancel", { id }),
};

/** Navegador: junta na memória e entrega como download do navegador no fim. */
const createMemoryFileStore = (): IncomingFileStore => {
  const files = new Map<string, { name: string; parts: BlobPart[] }>();
  return {
    create: async (id, name) => void files.set(id, { name, parts: [] }),
    append: async (id, bytes) => void files.get(id)?.parts.push(new Uint8Array(bytes)),
    finish: async (id) => {
      const file = files.get(id);
      files.delete(id);
      const link = Object.assign(document.createElement("a"), {
        href: URL.createObjectURL(new Blob(file?.parts ?? [])),
        download: file?.name ?? "arquivo",
      });
      link.click();
      return file?.name ?? "";
    },
    abort: async (id) => void files.delete(id),
  };
};

const READ_CHUNK = 256 * 1024;

/** Arquivo no disco: o Rust lê os pedaços (o IBB pede 256 KB por vez). */
const diskSource = (path: string, size: number): FileSource => ({
  size,
  path,
  read: async (offset, length) =>
    new Uint8Array(
      await invoke<ArrayBuffer>("read_file_chunk", {
        path,
        offset,
        length: Math.min(length, READ_CHUNK * 4),
      }),
    ),
});

/** Arquivo em memória (navegador): lê pelo `Blob.slice`, também sem carregar tudo de uma vez. */
const memorySource = (file: File): FileSource => ({
  size: file.size,
  read: async (offset, length) =>
    new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
});

export interface TransferBridge {
  createNative(routeHint: () => string | undefined): TransferNative | undefined;
  createFileStore(): IncomingFileStore;
  sourceOf(item: { path?: string; file?: File; size: number }): FileSource;
}

const SOURCES = {
  disk: (item: { path?: string; size: number }) => diskSource(item.path ?? "", item.size),
  memory: (item: { file?: File; size: number }) => memorySource(item.file ?? new File([], "")),
};

export const transferBridge: TransferBridge = isTauri()
  ? {
      createNative: createTauriTransferNative,
      createFileStore: () => tauriFileStore,
      sourceOf: (item) => SOURCES[item.path ? "disk" : "memory"](item),
    }
  : {
      createNative: () => undefined,
      createFileStore: createMemoryFileStore,
      sourceOf: (item) => SOURCES.memory(item),
    };
