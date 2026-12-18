/**
 * Biblioteca local de figurinhas (IndexedDB, fora do localStorage que tem limite de 5 MB).
 * Guarda o arquivo em base64 com o hash, que é o que identifica a figurinha nos dois formatos.
 */
import { createStore, del, entries, keys, set } from "idb-keyval";
import { fromBase64, toBase64 } from "@core/encoding/base64";
import { sha256Hex } from "@core/encoding/sha256";

export interface StoredSticker {
  hash: string;
  mime: string;
  data: string;
  size: number;
  addedAt: number;
}

const store = createStore("fagulha-stickers", "stickers");

const saveBytes = async (bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<StoredSticker> => {
  const sticker: StoredSticker = {
    hash: await sha256Hex(bytes),
    mime,
    data: toBase64(bytes),
    size: bytes.length,
    addedAt: Date.now(),
  };
  await set(sticker.hash, sticker, store);
  return sticker;
};

const ACCEPTED_MIMES = new Set(["image/png", "image/webp", "image/gif", "image/jpeg"]);

export const isStickerFile = (file: File) => ACCEPTED_MIMES.has(file.type);

export const importSticker = async (file: File) =>
  saveBytes(new Uint8Array(await file.arrayBuffer()), file.type || "image/png");

/** Figurinha que chegou numa mensagem e o usuário quis guardar. O hash evita duplicar. */
export const saveReceivedSticker = async ({ mime, data }: { mime: string; data: string }) => {
  const bytes = fromBase64(data);
  if (!bytes) throw new InvalidStickerError();
  return saveBytes(bytes, mime);
};

export class InvalidStickerError extends Error {
  constructor() {
    super("Não foi possível salvar esta figurinha.");
    this.name = new.target.name;
  }
}

export const listStickers = async () =>
  (await entries<string, StoredSticker>(store))
    .map(([, s]) => s)
    .toSorted((a, b) => b.addedAt - a.addedAt);

/** Só os hashes: saber se uma figurinha já está salva sem carregar a coleção inteira. */
export const listStickerHashes = () => keys<string>(store);

/** O hash que identifica a figurinha na coleção (o mesmo do `saveBytes`); vazio se inválida. */
export const hashOfSticker = async (data: string) => {
  const bytes = fromBase64(data);
  return bytes ? sha256Hex(bytes) : "";
};

export const removeSticker = (hash: string) => del(hash, store);
