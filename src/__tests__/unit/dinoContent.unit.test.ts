/**
 * Corpo de mensagem do Dino custom: eventos (`dinoevt:v2`), figurinhas (`dinosticker:v1` inline e
 * por URL, `dinosticker:v2` por referência no PubSub) e texto. Junto com a criptografia, decide o
 * que chega e como sai. Sem rede.
 */
import { describe, expect, test } from "bun:test";
import {
  decodeIncomingBody,
  encodeOutgoingBody,
  parseDinoContent,
  serializeDinoContent,
} from "@core/dino/dinoContent";
import { encryptDinoText } from "@core/dino/dinoCrypto";

describe("parseDinoContent", () => {
  test.each(["party", "space", "attention"] as const)("evento %s", (event) => {
    expect(parseDinoContent(`dinoevt:v2:${event}`)).toEqual({ kind: "event", event });
  });

  test("evento desconhecido vira texto, para não sumir mensagem", () => {
    expect(parseDinoContent("dinoevt:v2:festa")).toEqual({
      kind: "text",
      text: "dinoevt:v2:festa",
    });
  });

  test("figurinha inline v1", () => {
    expect(parseDinoContent("dinosticker:v1:base64:image/webp:UklGRg==")).toEqual({
      kind: "sticker",
      sticker: { source: "inline", mime: "image/webp", data: "UklGRg==" },
    });
  });

  test("figurinha v1 por URL (legado), com ':' dentro da URL", () => {
    expect(parseDinoContent("dinosticker:v1:abc123:http://srv:8080/f.png")).toEqual({
      kind: "sticker",
      sticker: { source: "url", hash: "abc123", url: "http://srv:8080/f.png" },
    });
  });

  test("figurinha v2 por referência no PubSub", () => {
    expect(
      parseDinoContent(
        "dinosticker:v2:9f86d0:3:image/webp:pubsub.example.com:figurinhas-marcos",
      ),
    ).toEqual({
      kind: "sticker",
      sticker: {
        source: "pubsub",
        hash: "9f86d0",
        chunks: 3,
        mime: "image/webp",
        service: "pubsub.example.com",
        node: "figurinhas-marcos",
      },
    });
  });

  test("figurinha malformada vira texto", () => {
    expect(parseDinoContent("dinosticker:v1:base64:semdados")).toEqual({
      kind: "text",
      text: "dinosticker:v1:base64:semdados",
    });
    expect(parseDinoContent("dinosticker:v2:hash:zero:image/png:svc:no")).toEqual({
      kind: "text",
      text: "dinosticker:v2:hash:zero:image/png:svc:no",
    });
  });

  test("texto comum", () => {
    expect(parseDinoContent("bom dia")).toEqual({ kind: "text", text: "bom dia" });
  });
});

describe("serializeDinoContent", () => {
  test.each([
    "dinoevt:v2:attention",
    "dinosticker:v1:base64:image/png:iVBORw==",
    "dinosticker:v1:abc:http://x/y.png",
    "dinosticker:v2:9f86d0:3:image/webp:pubsub.example.com:figurinhas-marcos",
    "texto ```js\nx\n```",
  ])("ida e volta preserva o corpo: %s", (body) => {
    expect(serializeDinoContent(parseDinoContent(body))).toBe(body);
  });
});

describe("decodeIncomingBody", () => {
  test("decifra antes de classificar: evento cifrado é evento", async () => {
    const body = await encryptDinoText("dinoevt:v2:attention");
    expect(await decodeIncomingBody(body)).toEqual({
      content: { kind: "event", event: "attention" },
      encrypted: true,
    });
  });

  test("texto aberto do Spark", async () => {
    expect(await decodeIncomingBody("olá")).toEqual({
      content: { kind: "text", text: "olá" },
      encrypted: false,
    });
  });

  test("cifrado que não decifra fica marcado como não cifrado e mostra o corpo cru", async () => {
    expect(await decodeIncomingBody("dinoenc:v2:xx")).toEqual({
      content: { kind: "text", text: "dinoenc:v2:xx" },
      encrypted: false,
    });
  });
});

describe("encodeOutgoingBody", () => {
  test("cadeado fechado cifra", async () => {
    const body = await encodeOutgoingBody({ kind: "text", text: "segredo" }, { encrypt: true });
    expect(body.startsWith("dinoenc:v2:")).toBe(true);
    expect(await decodeIncomingBody(body)).toEqual({
      content: { kind: "text", text: "segredo" },
      encrypted: true,
    });
  });

  test("cadeado aberto manda texto puro", async () => {
    expect(await encodeOutgoingBody({ kind: "text", text: "aberto" }, { encrypt: false })).toBe(
      "aberto",
    );
  });
});
