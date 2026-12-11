/**
 * Quando a figurinha vai inline (`dinosticker:v1:base64`, que o Dino entende) e quando vai por
 * referência no PubSub (`dinosticker:v2`, só o Fagulha por enquanto).
 *
 * O Openfire anuncia stanza de no máximo 1 MiB e DERRUBA A CONEXÃO quando passa. Com o cadeado
 * fechado o corpo é base64 de base64 (dinoenc sobre a figurinha), então o limite cai.
 */
export const MAX_STANZA_BYTES = 1024 * 1024;
export const STANZA_OVERHEAD_BYTES = 8 * 1024;
const HEADER_BYTES = 64;
const AES_EXTRA_BYTES = 16 + 16 + 16;

const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;
const bytesFittingBase64 = (length: number) => Math.floor(length / 4) * 3;

const BODY_LIMIT = MAX_STANZA_BYTES - STANZA_OVERHEAD_BYTES;

const MAX_PLAIN_BODY: Record<"true" | "false", number> = {
  false: BODY_LIMIT,
  true: bytesFittingBase64(BODY_LIMIT - "dinoenc:v2:".length) - AES_EXTRA_BYTES,
};

export const maxInlineStickerBytes = ({ encrypt }: { encrypt: boolean }) =>
  bytesFittingBase64(MAX_PLAIN_BODY[`${encrypt}`] - HEADER_BYTES);

/** Acima disso seriam dezenas de pedaços no PubSub (nó com 1000 itens para todas as figurinhas). */
export const MAX_STICKER_BYTES = 10 * 1024 * 1024;

export type StickerTransport = "inline" | "pubsub" | "too_large";

export const chooseStickerTransport = ({
  size,
  encrypt,
}: {
  size: number;
  encrypt: boolean;
}): StickerTransport => {
  if (size > MAX_STICKER_BYTES) return "too_large";
  return size <= maxInlineStickerBytes({ encrypt }) ? "inline" : "pubsub";
};

export { base64Length };
