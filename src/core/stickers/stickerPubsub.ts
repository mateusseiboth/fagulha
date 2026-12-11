/**
 * Figurinha grande (`dinosticker:v2`): o Openfire derruba a conexão com stanza acima de 1 MiB, então
 * o arquivo vai em pedaços para um nó PubSub do próprio usuário e a mensagem leva só a referência.
 *
 * O nó padrão do Openfire aceita 5120 bytes e 1 item sem persistir: ele é criado já configurado
 * (1 000 000 bytes por item, 1000 itens, persistente). Os pedaços ficam SEMPRE cifrados
 * (`dinoenc:v2`): assim a mesma figurinha tem sempre os mesmos pedaços e não sobe duas vezes.
 */
import { xml, type Element } from "@xmpp/xml";
import type { StickerRef } from "@core/dino/dinoContent";
import { decryptDinoText, encryptDinoText, isDinoEncrypted } from "@core/dino/dinoCrypto";
import { fromBase64 } from "@core/encoding/base64";
import { sha256Hex } from "@core/encoding/sha256";
import { NS } from "@core/xmpp/namespaces";

/** Bem abaixo de 1 MiB com o envelope do IQ (testado no servidor com itens de 700 KB). */
export const STICKER_CHUNK_CHARS = 700_000;

const STICKER_NS = "urn:fagulha:sticker:0";

type PubsubSticker = Extract<StickerRef, { source: "pubsub" }>;

export const splitChunks = (text: string, size: number) =>
  Array.from({ length: Math.ceil(text.length / size) }, (_, i) =>
    text.slice(i * size, (i + 1) * size),
  );

const itemId = (hash: string, index: number) => `${hash}-${index}`;

const field = (name: string, value: string) => xml("field", { var: name }, xml("value", {}, value));

const buildCreateNode = (service: string, node: string) =>
  xml(
    "iq",
    { type: "set", to: service },
    xml(
      "pubsub",
      { xmlns: NS.PUBSUB },
      xml("create", { node }),
      xml(
        "configure",
        {},
        xml(
          "x",
          { xmlns: "jabber:x:data", type: "submit" },
          field("FORM_TYPE", "http://jabber.org/protocol/pubsub#node_config"),
          field("pubsub#max_payload_size", "1000000"),
          field("pubsub#max_items", "1000"),
          field("pubsub#persist_items", "1"),
          field("pubsub#access_model", "open"),
        ),
      ),
    ),
  );

const buildPublish = (service: string, node: string, id: string, payload: string) =>
  xml(
    "iq",
    { type: "set", to: service },
    xml(
      "pubsub",
      { xmlns: NS.PUBSUB },
      xml("publish", { node }, xml("item", { id }, xml("sticker", { xmlns: STICKER_NS }, payload))),
    ),
  );

const buildFetch = (service: string, node: string, id: string) =>
  xml(
    "iq",
    { type: "get", to: service },
    xml("pubsub", { xmlns: NS.PUBSUB }, xml("items", { node }, xml("item", { id }))),
  );

const readChunk = (iq: Element) =>
  iq
    .getChild("pubsub", NS.PUBSUB)
    ?.getChild("items")
    ?.getChild("item")
    ?.getChild("sticker", STICKER_NS)
    ?.text();

export class StickerUnavailableError extends Error {
  constructor() {
    super("Figurinha indisponível.");
    this.name = new.target.name;
  }
}

export const createStickerPubsub = ({
  me,
  request,
}: {
  me: string;
  request: (iq: Element) => Promise<Element>;
}) => {
  const [local = me, domain = me] = me.split("@");
  const service = `pubsub.${domain}`;
  const node = `fagulha-stickers-${local}`;

  const fetchChunk = async (
    ref: { service: string; node: string; hash: string },
    index: number,
  ) => {
    const chunk = readChunk(
      await request(buildFetch(ref.service, ref.node, itemId(ref.hash, index))),
    );
    if (chunk === undefined) throw new StickerUnavailableError();
    return chunk;
  };

  const isPublished = (hash: string) =>
    fetchChunk({ service, node, hash }, 0).then(
      () => true,
      () => false,
    );

  const publishChunks = async (hash: string, chunks: string[]) => {
    // Nó já existente responde "conflict": segue para publicar.
    await request(buildCreateNode(service, node)).catch(() => undefined);
    for (const [index, chunk] of chunks.entries())
      await request(buildPublish(service, node, itemId(hash, index), chunk));
  };

  const publish = async ({
    mime,
    data,
  }: {
    mime: string;
    data: string;
  }): Promise<PubsubSticker> => {
    const bytes = fromBase64(data);
    if (!bytes) throw new StickerUnavailableError();
    const hash = await sha256Hex(bytes);
    const chunks = splitChunks(await encryptDinoText(data), STICKER_CHUNK_CHARS);
    if (!(await isPublished(hash))) await publishChunks(hash, chunks);
    return { source: "pubsub", hash, chunks: chunks.length, mime, service, node };
  };

  const fetch = async (ref: PubsubSticker) => {
    const joined = (
      await Promise.all(Array.from({ length: ref.chunks }, (_, i) => fetchChunk(ref, i)))
    ).join("");
    const data = isDinoEncrypted(joined) ? await decryptDinoText(joined) : joined;
    const bytes = fromBase64(data);
    if (!bytes || (await sha256Hex(bytes)) !== ref.hash) throw new StickerUnavailableError();
    return { mime: ref.mime, data };
  };

  return { publish, fetch };
};

export type StickerPubsub = ReturnType<typeof createStickerPubsub>;
