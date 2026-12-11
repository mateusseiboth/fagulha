/** WhatsApp/Telegram: tipo de mídia no envio, busca e links da conversa. Puro. */
import { describe, expect, test } from "bun:test";
import {
  collectProviderLinks,
  searchProviderMessages,
  sendKindOf,
} from "@core/sidecar/providerMedia";
import type { SidecarMessage } from "@core/sidecar/sidecarTypes";

describe("sendKindOf", () => {
  test.each([
    ["image/png", "image"],
    ["image/gif", "image"],
    ["video/mp4", "video"],
    ["audio/mpeg", "audio"],
    ["application/pdf", "document"],
    ["application/octet-stream", "document"],
  ] as const)("%s → %s", (mime, kind) => expect(sendKindOf(mime)).toBe(kind));
});

const msg = (
  id: string,
  text: string | undefined,
  over: Partial<SidecarMessage> = {},
): SidecarMessage => ({
  id,
  chatId: "c",
  senderId: "s",
  senderName: "Ana",
  fromMe: false,
  timestamp: Number(id),
  ...(text === undefined ? {} : { text }),
  ...over,
});

describe("searchProviderMessages", () => {
  test("texto, legenda e nome de arquivo, sem acento", () => {
    const mensagens = [
      msg("1", "Reunião amanhã"),
      msg("2", undefined, {
        media: { kind: "document", mime: "application/pdf", fileName: "Contrato.pdf" },
      }),
      msg("3", undefined, {
        media: { kind: "image", mime: "image/jpeg", caption: "foto da reuniao" },
      }),
      msg("4", "nada"),
    ];
    expect(searchProviderMessages(mensagens, "reuniao")).toEqual(["1", "3"]);
    expect(searchProviderMessages(mensagens, "contrato")).toEqual(["2"]);
  });
});

describe("collectProviderLinks", () => {
  test("links do texto e da legenda, mais recentes primeiro", () => {
    const links = collectProviderLinks([
      msg("1", "veja https://a.com"),
      msg("2", undefined, {
        media: { kind: "image", mime: "image/png", caption: "https://b.com" },
      }),
    ]);
    expect(links.map((l) => l.url)).toEqual(["https://b.com", "https://a.com"]);
  });
});
