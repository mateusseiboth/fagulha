/**
 * Fotos dos contatos: o hash chega na presença (XEP-0153); se ainda não temos aquela foto,
 * busca o vCard. Fila com 2 por vez para não inundar o servidor ao logar com o roster inteiro.
 * A imagem fica no IndexedDB pelo hash: a mesma foto não é baixada de novo.
 */
import { createStore, get, set } from "idb-keyval";
import { fromBase64, toBase64 } from "@core/encoding/base64";
import type { VcardPhoto } from "@core/xmpp/stanzas/vcard";
import { useAccountStore } from "@stores/useAccountStore";
import { useAvatarStore } from "@stores/useAvatarStore";
import { getSession } from "@features/xmpp/xmppRuntime";

const store = createStore("fagulha-avatars", "photos");
const MAX_PARALLEL = 2;
const AVATAR_SIZE = 96;

const queue: string[] = [];
const queued = new Set<string>();
let running = 0;

const sha1Hex = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

const toDataUrl = (photo: VcardPhoto) => `data:${photo.mime};base64,${photo.data}`;

const show = (hash: string, photo: VcardPhoto) =>
  useAvatarStore.getState().setUrl(hash, toDataUrl(photo));

/** Já temos a foto deste hash no disco? Então só mostra. */
const loadCached = async (hash: string) => {
  if (useAvatarStore.getState().urls[hash]) return true;
  const photo = await get<VcardPhoto>(hash, store);
  if (!photo) return false;
  show(hash, photo);
  return true;
};

const fetchOne = async (jid: string) => {
  const photo = await getSession()
    ?.fetchPhoto(jid)
    .catch(() => undefined);
  if (!photo) return;
  const bytes = fromBase64(photo.data);
  if (!bytes) return;
  const hash = await sha1Hex(bytes);
  await set(hash, photo, store);
  useAvatarStore.getState().setHash(jid, hash);
  show(hash, photo);
};

const pump = () => {
  while (running < MAX_PARALLEL && queue.length > 0) {
    const jid = queue.shift()!;
    running += 1;
    void fetchOne(jid).finally(() => {
      running -= 1;
      queued.delete(jid);
      pump();
    });
  }
};

const enqueue = (jid: string) => {
  if (queued.has(jid)) return;
  queued.add(jid);
  queue.push(jid);
  pump();
};

/** Presença trouxe hash: `""` quer dizer "sem foto"; hash novo que não temos, busca. */
export const onPhotoHash = async (jid: string, hash: string | undefined) => {
  if (hash === undefined) return;
  useAvatarStore.getState().setHash(jid, hash || undefined);
  if (!hash || (await loadCached(hash))) return;
  enqueue(jid);
};

/** Ao logar: mostra o que já está no disco e busca quem nunca teve foto conhecida. */
export const prefetchAvatars = async (jids: readonly string[]) => {
  const { hashes } = useAvatarStore.getState();
  for (const jid of jids) {
    const hash = hashes[jid];
    if (hash && (await loadCached(hash))) continue;
    enqueue(jid);
  }
};

/** Recorta no centro, reduz para 96x96 e grava em PNG (o Spark mostra até 96 px). */
const resizeToPng = async (file: File) => {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(AVATAR_SIZE, AVATAR_SIZE);
  canvas
    .getContext("2d")
    ?.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );
  return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
};

export const changeMyAvatar = async (file: File) => {
  const session = getSession();
  if (!session) throw new Error("Sem conexão. A foto não foi trocada.");
  const bytes = await resizeToPng(file);
  const photo: VcardPhoto = { mime: "image/png", data: toBase64(bytes) };
  const hash = await sha1Hex(bytes);
  await session.publishAvatar(photo, hash);
  await set(hash, photo, store);
  const me = useAccountStore.getState().me ?? "";
  useAvatarStore.getState().setMyHash(hash);
  useAvatarStore.getState().setHash(me, hash);
  show(hash, photo);
};
