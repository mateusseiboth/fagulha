/**
 * Foto de perfil (vCard-temp + XEP-0153, como o Spark e o Dino) e mensagem automática de férias
 * (mesma regra do Dino custom). Puro, sem rede.
 */
import { describe, expect, test } from "bun:test";
import { parse } from "ltx";
import { sniffImageMime } from "@core/encoding/imageMime";
import { shouldReplyVacation, VACATION_COOLDOWN_MS } from "@core/presence/vacationPolicy";
import { parseIncomingMessage, type ChatMessage } from "@core/xmpp/stanzas/message";
import { buildPresence, parsePresence } from "@core/xmpp/stanzas/presence";
import { buildVcardQuery, buildVcardWithPhoto, parseVcardPhoto } from "@core/xmpp/stanzas/vcard";

const EU = "marcos@example.com";
const PNG = "iVBORw0KGgo="; // 89 50 4E 47 0D 0A 1A 0A

describe("sniffImageMime", () => {
  test("pelos bytes, não pelo rótulo", () => {
    expect(sniffImageMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      "image/png",
    );
    expect(sniffImageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageMime(Uint8Array.from([0x47, 0x49, 0x46, 0x38]))).toBe("image/gif");
    expect(sniffImageMime(new TextEncoder().encode("RIFF1234WEBP"))).toBe("image/webp");
    expect(sniffImageMime(Uint8Array.from([1, 2, 3]))).toBeUndefined();
  });
});

describe("vCard", () => {
  test("pede o vCard de um contato", () => {
    const el = buildVcardQuery("ana@q");
    expect(el.attrs).toMatchObject({ type: "get", to: "ana@q" });
    expect(el.getChild("vCard", "vcard-temp")).toBeDefined();
  });

  test("lê a foto e corrige o tipo errado do Spark (PNG rotulado como JPEG)", () => {
    const iq = parse(
      `<iq type="result"><vCard xmlns="vcard-temp"><FN>Ana</FN><PHOTO><TYPE>image/jpeg</TYPE><BINVAL>${PNG}</BINVAL></PHOTO></vCard></iq>`,
    );
    expect(parseVcardPhoto(iq)).toEqual({ mime: "image/png", data: PNG });
  });

  test("vCard sem foto", () => {
    expect(
      parseVcardPhoto(
        parse(`<iq type="result"><vCard xmlns="vcard-temp"><FN>Ana</FN></vCard></iq>`),
      ),
    ).toBeUndefined();
  });

  test("trocar a foto preserva os outros campos do vCard", () => {
    const atual = parse(
      `<iq type="result"><vCard xmlns="vcard-temp"><FN>Marcos</FN><EMAIL><USERID>x@y</USERID></EMAIL><PHOTO><TYPE>image/png</TYPE><BINVAL>velha</BINVAL></PHOTO></vCard></iq>`,
    );
    const vcard = buildVcardWithPhoto(atual, { mime: "image/png", data: PNG }).getChild(
      "vCard",
      "vcard-temp",
    );
    expect(vcard?.getChildText("FN")).toBe("Marcos");
    expect(vcard?.getChild("EMAIL")?.getChildText("USERID")).toBe("x@y");
    expect(vcard?.getChildren("PHOTO")).toHaveLength(1);
    expect(vcard?.getChild("PHOTO")?.getChildText("BINVAL")).toBe(PNG);
  });
});

describe("hash da foto na presença (XEP-0153)", () => {
  test("lê o hash do contato", () => {
    const el = parse(
      `<presence from="ana@q/Spark"><x xmlns="vcard-temp:x:update"><photo>abc123</photo></x></presence>`,
    );
    expect(parsePresence(el)).toMatchObject({
      kind: "presence",
      jid: "ana@q",
      photoHash: "abc123",
    });
  });

  test("publica o meu hash", () => {
    const el = buildPresence(
      { show: "online", auto: false },
      { capsVer: "v", photoHash: "def456" },
    );
    expect(el.getChild("x", "vcard-temp:x:update")?.getChildText("photo")).toBe("def456");
  });
});

const msg = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "m",
  conversationId: "ana@q",
  from: "ana@q/dino",
  direction: "in",
  type: "chat",
  timestamp: 1000,
  content: { kind: "text", text: "oi" },
  encrypted: false,
  ...over,
});

describe("shouldReplyVacation", () => {
  const base = {
    enabled: true,
    text: "Estou de férias.",
    lastRepliedAt: undefined,
    now: 10_000_000,
  };

  test("responde mensagem direta recebida", () => {
    expect(shouldReplyVacation({ ...base, message: msg() })).toBe(true);
  });

  test.each([
    ["desligado", { enabled: false }],
    ["sem texto", { text: "  " }],
  ])("não responde quando %s", (_, over) => {
    expect(shouldReplyVacation({ ...base, ...over, message: msg() })).toBe(false);
  });

  test.each([
    ["sala", msg({ type: "groupchat" })],
    ["mensagem minha", msg({ direction: "out" })],
    ["cópia de outro aparelho meu (carbon)", msg({ carbon: true })],
    ["arquivo", msg({ content: { kind: "file", transferId: "s", name: "a", size: 1, mime: "x" } })],
  ])("não responde %s", (_, message) => {
    expect(shouldReplyVacation({ ...base, message })).toBe(false);
  });

  test("no máximo uma vez por hora por contato", () => {
    expect(
      shouldReplyVacation({
        ...base,
        message: msg(),
        lastRepliedAt: base.now - VACATION_COOLDOWN_MS + 1,
      }),
    ).toBe(false);
    expect(
      shouldReplyVacation({
        ...base,
        message: msg(),
        lastRepliedAt: base.now - VACATION_COOLDOWN_MS,
      }),
    ).toBe(true);
  });
});

describe("carbon recebido é marcado", () => {
  test("o Dino em outro aparelho também responde férias: não responder em dobro", async () => {
    const el = parse(
      `<message from="${EU}" to="${EU}/fag"><received xmlns="urn:xmpp:carbons:2"><forwarded xmlns="urn:xmpp:forward:0">` +
        `<message xmlns="jabber:client" from="ana@q/d" to="${EU}/dino" type="chat" id="c"><body>oi</body></message></forwarded></received></message>`,
    );
    expect(await parseIncomingMessage(el, { me: EU })).toMatchObject({ message: { carbon: true } });
  });
});
