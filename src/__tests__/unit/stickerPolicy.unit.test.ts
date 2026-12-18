/**
 * Limite da figurinha inline. O corpo cifrado é base64 DE OUTRO base64: o limite cai bastante
 * com o cadeado fechado. Corpo acima do que o MAM grava some do histórico ao reabrir.
 */
import { describe, expect, test } from "bun:test";
import { encodeOutgoingBody } from "@core/dino/dinoContent";
import {
  chooseStickerTransport,
  MAX_ARCHIVED_BODY_BYTES,
  maxInlineStickerBytes,
  MAX_STICKER_BYTES,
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
  test.each([true, false])("no limite, o corpo (cifrado=%p) cabe no histórico", async (encrypt) => {
    const body = await corpoDaFigurinha(maxInlineStickerBytes({ encrypt }), encrypt);
    expect(body.length).toBeLessThanOrEqual(MAX_ARCHIVED_BODY_BYTES);
  });

  test("cifrado o limite é menor", () => {
    expect(maxInlineStickerBytes({ encrypt: true })).toBeLessThan(
      maxInlineStickerBytes({ encrypt: false }),
    );
  });
});

describe("chooseStickerTransport", () => {
  test("cabe: vai inline", () => {
    expect(chooseStickerTransport({ size: 20_000, encrypt: true })).toBe("inline");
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
