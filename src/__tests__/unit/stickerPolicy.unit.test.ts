/**
 * Limite da figurinha inline. O corpo cifrado é base64 DE OUTRO base64: o limite cai bastante
 * com o cadeado fechado. Estourar o stanza de 1 MiB derruba a conexão inteira no Openfire.
 */
import { describe, expect, test } from "bun:test";
import { encodeOutgoingBody } from "@core/dino/dinoContent";
import {
  chooseStickerTransport,
  maxInlineStickerBytes,
  MAX_STANZA_BYTES,
  MAX_STICKER_BYTES,
  STANZA_OVERHEAD_BYTES,
} from "@core/stickers/stickerPolicy";

const corpoDaFigurinha = async (bytes: number, encrypt: boolean) =>
  encodeOutgoingBody(
    {
      kind: "sticker",
      sticker: { source: "inline", mime: "image/webp", data: btoa("x".repeat(bytes)) },
    },
    { encrypt },
  );

describe("maxInlineStickerBytes", () => {
  test.each([true, false])("no limite, o corpo (cifrado=%p) cabe no stanza", async (encrypt) => {
    const body = await corpoDaFigurinha(maxInlineStickerBytes({ encrypt }), encrypt);
    expect(body.length).toBeLessThanOrEqual(MAX_STANZA_BYTES - STANZA_OVERHEAD_BYTES);
  });

  test("cifrado o limite é menor", () => {
    expect(maxInlineStickerBytes({ encrypt: true })).toBeLessThan(
      maxInlineStickerBytes({ encrypt: false }),
    );
  });
});

describe("chooseStickerTransport", () => {
  test("cabe: vai inline (o Dino entende)", () => {
    expect(chooseStickerTransport({ size: 200_000, encrypt: true })).toBe("inline");
  });
  test("não cabe: vai por referência no PubSub", () => {
    expect(chooseStickerTransport({ size: 2_000_000, encrypt: false })).toBe("pubsub");
  });
  test("acima de 10 MB é grande demais (seriam dezenas de pedaços no servidor)", () => {
    expect(chooseStickerTransport({ size: MAX_STICKER_BYTES, encrypt: true })).toBe("pubsub");
    expect(chooseStickerTransport({ size: MAX_STICKER_BYTES + 1, encrypt: true })).toBe(
      "too_large",
    );
  });
});
