/**
 * Criptografia de corpo do Dino custom (`libdino/src/util/text_crypto.vala`).
 *
 * `dinoenc:v2:` + base64(IV de 16 bytes || AES-256-CBC/PKCS7(texto UTF-8)).
 * `dinoenc:v1:` é o legado: hex do texto com XOR de uma chave fixa curta. Só se lê, nunca se envia.
 *
 * A chave é fixa, vem do build (`buildConfig`) e é a mesma do binário do Dino: isto NÃO protege contra quem tem o Dino em mãos, só
 * esconde o conteúdo de quem observa a rede. Mudar qualquer detalhe quebra a conversa com o Dino.
 */
import { buildConfig } from "@core/build/buildConfig";
import { fromBase64, toBase64 } from "@core/encoding/base64";

const V2_PREFIX = "dinoenc:v2:";
const V1_PREFIX = "dinoenc:v1:";
const BLOCK_SIZE = 16;

// O Vala copia só os 32 primeiros bytes da chave.
const V2_KEY_BYTES = new TextEncoder().encode(buildConfig.dinoV2Key).slice(0, 32);
const V1_KEY_BYTES = new TextEncoder().encode(buildConfig.dinoV1Key);

let v2KeyPromise: Promise<CryptoKey> | undefined;

const getV2Key = () => {
  v2KeyPromise ??= crypto.subtle.importKey("raw", V2_KEY_BYTES, "AES-CBC", false, [
    "encrypt",
    "decrypt",
  ]);
  return v2KeyPromise;
};

const fromHex = (hex: string): Uint8Array | undefined => {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return undefined;
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) =>
    Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );
};

const isValidV2Payload = (payload: Uint8Array) =>
  payload.length > BLOCK_SIZE && (payload.length - BLOCK_SIZE) % BLOCK_SIZE === 0;

const decryptV2 = async (body: string) => {
  const payload = fromBase64(body.slice(V2_PREFIX.length));
  if (!payload || !isValidV2Payload(payload)) return body;

  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-CBC", iv: payload.slice(0, BLOCK_SIZE) },
      await getV2Key(),
      payload.slice(BLOCK_SIZE),
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(plain);
  } catch {
    return body;
  }
};

const decryptV1 = async (body: string) => {
  const bytes = fromHex(body.slice(V1_PREFIX.length));
  if (!bytes) return body;

  const plain = bytes.map((b, i) => b ^ (V1_KEY_BYTES[i % V1_KEY_BYTES.length] ?? 0));
  // O Vala trata o resultado como string C: termina no primeiro byte nulo.
  const end = plain.indexOf(0);
  return new TextDecoder().decode(end < 0 ? plain : plain.slice(0, end));
};

const DECRYPTORS: ReadonlyArray<readonly [string, (body: string) => Promise<string>]> = [
  [V2_PREFIX, decryptV2],
  [V1_PREFIX, decryptV1],
];

export const isDinoEncrypted = (text: string) =>
  DECRYPTORS.some(([prefix]) => text.startsWith(prefix));

/** Decifra `dinoenc:v1`/`v2`. Qualquer outra coisa, ou payload inválido, volta como veio (igual ao Dino). */
export const decryptDinoText = async (text: string): Promise<string> => {
  const match = DECRYPTORS.find(([prefix]) => text.startsWith(prefix));
  if (!match) return text;
  return match[1](text);
};

/** Cifra no formato `dinoenc:v2`. O `iv` só é informado em teste; em produção é sempre aleatório. */
export const encryptDinoText = async (
  plain: string,
  iv: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(BLOCK_SIZE)),
) => {
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-CBC", iv },
      await getV2Key(),
      new TextEncoder().encode(plain),
    ),
  );
  const payload = new Uint8Array(BLOCK_SIZE + encrypted.length);
  payload.set(iv);
  payload.set(encrypted, BLOCK_SIZE);
  return V2_PREFIX + toBase64(payload);
};
