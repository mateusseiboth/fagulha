/**
 * Tipo da imagem pelos primeiros bytes. O rótulo que vem da rede não é confiável: o Spark grava
 * o avatar em PNG e rotula `image/jpeg`.
 */
const SIGNATURES: ReadonlyArray<readonly [string, (b: Uint8Array) => boolean]> = [
  ["image/png", (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/gif", (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38],
  [
    "image/webp",
    (b) =>
      new TextDecoder().decode(b.subarray(0, 4)) === "RIFF" &&
      new TextDecoder().decode(b.subarray(8, 12)) === "WEBP",
  ],
];

export const sniffImageMime = (bytes: Uint8Array) =>
  SIGNATURES.find(([, matches]) => matches(bytes))?.[0];
