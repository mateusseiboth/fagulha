/**
 * Figurinha grande pelo PubSub do Openfire (`dinosticker:v2`): o arquivo vai em pedaços para um nó
 * do próprio usuário e a mensagem leva só a referência. PubSub falso em memória, sem rede.
 */
import { describe, expect, test } from "bun:test";
import { xml, type Element } from "@xmpp/xml";
import { toBase64 } from "@core/encoding/base64";
import {
  createStickerPubsub,
  splitChunks,
  STICKER_CHUNK_CHARS,
} from "@core/stickers/stickerPubsub";
import { NS } from "@core/xmpp/namespaces";

const EU = "marcos@example.com";

/** Servidor que guarda os itens publicados e responde item inexistente com erro, como o Openfire. */
const makeServer = () => {
  const items = new Map<string, string>();
  const publishes: Element[] = [];
  const request = async (iq: Element) => {
    const pubsub = iq.getChild("pubsub", NS.PUBSUB);
    const publish = pubsub?.getChild("publish");
    if (publish) {
      publishes.push(iq);
      const item = publish.getChild("item");
      items.set(String(item?.attrs.id), item?.getChild("sticker")?.text() ?? "");
      return xml("iq", { type: "result" });
    }
    const wanted = pubsub?.getChild("items")?.getChild("item")?.attrs.id;
    if (wanted === undefined) return xml("iq", { type: "result" });
    const found = items.get(String(wanted));
    if (found === undefined) throw new Error("item-not-found");
    return xml(
      "iq",
      { type: "result" },
      xml(
        "pubsub",
        { xmlns: NS.PUBSUB },
        xml(
          "items",
          {},
          xml("item", { id: wanted }, xml("sticker", { xmlns: "urn:fagulha:sticker:0" }, found)),
        ),
      ),
    );
  };
  return { items, publishes, request };
};

/** 1,5 MB de "imagem": passa do limite de uma mensagem e precisa de mais de um pedaço. */
const bigImage = () => toBase64(Uint8Array.from({ length: 1_500_000 }, (_, i) => i % 251));

describe("splitChunks", () => {
  test("corta em pedaços do tamanho pedido", () => {
    expect(splitChunks("abcdefg", 3)).toEqual(["abc", "def", "g"]);
  });
});

describe("figurinha pelo PubSub", () => {
  test("publica em pedaços e lê de volta igual", async () => {
    const server = makeServer();
    const pubsub = createStickerPubsub({ me: EU, request: server.request });
    const data = bigImage();

    const ref = await pubsub.publish({ mime: "image/png", data });

    expect(ref).toMatchObject({
      source: "pubsub",
      mime: "image/png",
      service: "pubsub.example.com",
      node: "fagulha-stickers-marcos",
    });
    expect(ref.chunks).toBe(server.publishes.length);
    expect(ref.chunks).toBeGreaterThan(data.length / STICKER_CHUNK_CHARS);
    expect(server.publishes.every((iq) => iq.toString().length < 1024 * 1024)).toBe(true);
    expect(await pubsub.fetch(ref)).toEqual({ mime: "image/png", data });
  });

  test("os pedaços ficam cifrados no servidor e voltam abertos", async () => {
    const server = makeServer();
    const pubsub = createStickerPubsub({ me: EU, request: server.request });
    const data = bigImage();
    const ref = await pubsub.publish({ mime: "image/webp", data });
    expect(server.items.get(`${ref.hash}-0`)?.startsWith("dinoenc:v2:")).toBe(true);
    expect(await pubsub.fetch(ref)).toEqual({ mime: "image/webp", data });
  });

  test("figurinha já publicada não sobe de novo", async () => {
    const server = makeServer();
    const pubsub = createStickerPubsub({ me: EU, request: server.request });
    const data = bigImage();
    await pubsub.publish({ mime: "image/png", data });
    const before = server.publishes.length;
    await pubsub.publish({ mime: "image/png", data });
    expect(server.publishes.length).toBe(before);
  });

  test("conteúdo que não bate com o hash é recusado", async () => {
    const server = makeServer();
    const pubsub = createStickerPubsub({ me: EU, request: server.request });
    const ref = await pubsub.publish({ mime: "image/png", data: bigImage() });
    server.items.set(`${ref.hash}-0`, "AAAA");
    expect(pubsub.fetch(ref)).rejects.toThrow();
  });
});
