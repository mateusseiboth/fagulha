/**
 * Base64 de bytes. Em blocos: `String.fromCharCode(...bytes)` de uma vez estoura a pilha com
 * arquivos grandes (figurinha de centenas de KB).
 */
const CHUNK = 0x8000;

export const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK)
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
};

export const fromBase64 = (text: string): Uint8Array<ArrayBuffer> | undefined => {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
};
