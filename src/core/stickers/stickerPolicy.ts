/**
 * Quando a figurinha vai inline (`dinosticker:v1:base64`) e quando vai por referência no PubSub
 * (`dinosticker:v2`).
 *
 * O limite é o do HISTÓRICO, não o do stanza. O Openfire aceita stanza de até 1 MiB, mas o MAM do
 * plugin de monitoramento grava corpo e stanza em coluna TEXT do MySQL (64 KB). Corpo acima disso
 * chega na hora e some ao reabrir a conversa, e o lote gravado junto com ele se perde também.
 * Medido em 2026-12-18 numa conversa comigo mesmo: corpo de 45 KB ficou no MAM, o de 253 KB não.
 * Com o cadeado fechado o corpo é base64 de base64 (dinoenc sobre a figurinha), então o limite cai.
 */
export const MAX_ARCHIVED_BODY_BYTES = 44 * 1024;
const HEADER_BYTES = 64;
const AES_EXTRA_BYTES = 16 + 16 + 16;

const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;
const bytesFittingBase64 = (length: number) => Math.floor(length / 4) * 3;

const MAX_PLAIN_BODY: Record<"true" | "false", number> = {
  false: MAX_ARCHIVED_BODY_BYTES,
  true: bytesFittingBase64(MAX_ARCHIVED_BODY_BYTES - "dinoenc:v2:".length) - AES_EXTRA_BYTES,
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
