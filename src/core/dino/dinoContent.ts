/**
 * Conteúdo do corpo de mensagem no protocolo do Dino custom.
 *
 * O corpo é decifrado PRIMEIRO e só depois classificado: o Dino cifra evento e figurinha como
 * qualquer texto. A classificação é uma lista de parsers (strategy); o primeiro que reconhece
 * o corpo vence, e o que ninguém reconhece é texto.
 */
import { decryptDinoText, encryptDinoText, isDinoEncrypted } from "@core/dino/dinoCrypto";

export const DinoEvent = { PARTY: "party", SPACE: "space", ATTENTION: "attention" } as const;
export type DinoEvent = (typeof DinoEvent)[keyof typeof DinoEvent];

export type StickerRef =
  | { source: "inline"; mime: string; data: string }
  | { source: "url"; hash: string; url: string }
  | { source: "pubsub"; hash: string; chunks: number; mime: string; service: string; node: string };

export type MessageContent =
  | { kind: "text"; text: string }
  | { kind: "event"; event: DinoEvent }
  | { kind: "sticker"; sticker: StickerRef };

const EVENT_PREFIX = "dinoevt:v2:";
const STICKER_V1_PREFIX = "dinosticker:v1:";
const STICKER_V1_INLINE_PREFIX = `${STICKER_V1_PREFIX}base64:`;
const STICKER_V2_PREFIX = "dinosticker:v2:";

const DINO_EVENTS = new Set<string>(Object.values(DinoEvent));

const isDinoEvent = (name: string): name is DinoEvent => DINO_EVENTS.has(name);

/** Divide no primeiro `:`. O resto pode conter `:` (URL, base64 não tem, mas URL tem). */
const splitFirst = (text: string): [string, string] | undefined => {
  const at = text.indexOf(":");
  if (at <= 0 || at === text.length - 1) return undefined;
  return [text.slice(0, at), text.slice(at + 1)];
};

type ContentParser = (body: string) => MessageContent | undefined;

const parseEvent: ContentParser = (body) => {
  if (!body.startsWith(EVENT_PREFIX)) return undefined;
  const name = body.slice(EVENT_PREFIX.length).trim();
  if (!isDinoEvent(name)) return undefined;
  return { kind: "event", event: name };
};

const parseInlineSticker: ContentParser = (body) => {
  if (!body.startsWith(STICKER_V1_INLINE_PREFIX)) return undefined;
  const parts = splitFirst(body.slice(STICKER_V1_INLINE_PREFIX.length));
  if (!parts) return undefined;
  const [mime, data] = parts;
  return { kind: "sticker", sticker: { source: "inline", mime, data } };
};

const parseUrlSticker: ContentParser = (body) => {
  if (!body.startsWith(STICKER_V1_PREFIX) || body.startsWith(STICKER_V1_INLINE_PREFIX))
    return undefined;
  const parts = splitFirst(body.slice(STICKER_V1_PREFIX.length));
  if (!parts) return undefined;
  const [hash, url] = parts;
  return { kind: "sticker", sticker: { source: "url", hash, url } };
};

const parsePubsubSticker: ContentParser = (body) => {
  if (!body.startsWith(STICKER_V2_PREFIX)) return undefined;
  const [hash, chunksText, mime, service, node, ...extra] = body
    .slice(STICKER_V2_PREFIX.length)
    .split(":");
  const chunks = Number(chunksText);
  if (!hash || !mime || !service || !node || extra.length > 0) return undefined;
  if (!Number.isInteger(chunks) || chunks < 1) return undefined;
  return { kind: "sticker", sticker: { source: "pubsub", hash, chunks, mime, service, node } };
};

const CONTENT_PARSERS: readonly ContentParser[] = [
  parseEvent,
  parseInlineSticker,
  parseUrlSticker,
  parsePubsubSticker,
];

export const parseDinoContent = (body: string): MessageContent =>
  CONTENT_PARSERS.reduce<MessageContent | undefined>(
    (found, parse) => found ?? parse(body),
    undefined,
  ) ?? {
    kind: "text",
    text: body,
  };

const STICKER_SERIALIZERS: {
  [S in StickerRef["source"]]: (s: Extract<StickerRef, { source: S }>) => string;
} = {
  inline: (s) => `${STICKER_V1_INLINE_PREFIX}${s.mime}:${s.data}`,
  url: (s) => `${STICKER_V1_PREFIX}${s.hash}:${s.url}`,
  pubsub: (s) => `${STICKER_V2_PREFIX}${s.hash}:${s.chunks}:${s.mime}:${s.service}:${s.node}`,
};

const serializeSticker = (sticker: StickerRef) =>
  (STICKER_SERIALIZERS[sticker.source] as (s: StickerRef) => string)(sticker);

const CONTENT_SERIALIZERS: {
  [K in MessageContent["kind"]]: (c: Extract<MessageContent, { kind: K }>) => string;
} = {
  text: (c) => c.text,
  event: (c) => `${EVENT_PREFIX}${c.event}`,
  sticker: (c) => serializeSticker(c.sticker),
};

export const serializeDinoContent = (content: MessageContent) =>
  (CONTENT_SERIALIZERS[content.kind] as (c: MessageContent) => string)(content);

export interface IncomingBody {
  content: MessageContent;
  /** Só é `true` quando o corpo veio cifrado E decifrou. É o que a tela mostra no cadeado da mensagem. */
  encrypted: boolean;
  /** Texto citado pela resposta (XEP-0461), já sem os `> `. */
  quote?: string;
}

/** Trecho do corpo em caracteres Unicode (não UTF-16), como o XEP-0428 e o Dino contam. */
export interface CharRange {
  start: number;
  end: number;
}

const cleanQuote = (fallback: string) =>
  fallback
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => line.replace(/^> ?/, ""))
    .join("\n");

const removeFallback = (plain: string, range?: CharRange) => {
  if (!range) return { text: plain };
  const chars = Array.from(plain);
  if (range.start < 0 || range.end > chars.length || range.start >= range.end)
    return { text: plain };
  return {
    text: [...chars.slice(0, range.start), ...chars.slice(range.end)].join(""),
    quote: cleanQuote(chars.slice(range.start, range.end).join("")),
  };
};

/**
 * Decifra, tira o fallback da resposta e SÓ ENTÃO classifica: com o `> citação\n` na frente, uma
 * figurinha respondida não seria reconhecida como figurinha.
 */
export const decodeIncomingBody = async (
  body: string,
  fallback?: CharRange,
): Promise<IncomingBody> => {
  const plain = await decryptDinoText(body);
  const encrypted = isDinoEncrypted(body) && plain !== body;
  const { text, quote } = removeFallback(plain, fallback);
  return { content: parseDinoContent(text), encrypted, ...(quote === undefined ? {} : { quote }) };
};

export const encodeOutgoingBody = async (
  content: MessageContent,
  { encrypt }: { encrypt: boolean },
) => {
  const plain = serializeDinoContent(content);
  if (!encrypt) return plain;
  return encryptDinoText(plain);
};
