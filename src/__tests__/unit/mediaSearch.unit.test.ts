/**
 * Visualizador interno (qual tela abre cada arquivo), galeria de links e busca na conversa.
 * Puro, sem DOM.
 */
import { describe, expect, test } from "bun:test";
import { collectLinks } from "@core/chat/links";
import { searchMessages } from "@core/chat/search";
import { mediaKindOf } from "@core/transfer/mediaKind";
import type { ChatMessage } from "@core/xmpp/stanzas/message";

describe("mediaKindOf", () => {
  test.each([
    ["image/png", "a.png", "image"],
    ["video/mp4", "a.mp4", "video"],
    ["audio/ogg", "nota.ogg", "audio"],
    ["application/pdf", "nota.pdf", "pdf"],
    ["application/octet-stream", "relatorio.PDF", "pdf"],
    ["text/plain", "log.txt", "text"],
    ["application/octet-stream", "script.sql", "text"],
    ["application/json", "dados.json", "text"],
    ["application/zip", "pacote.zip", "other"],
    ["application/octet-stream", "foto.JPG", "image"],
  ] as const)("%s %s → %s", (mime, name, kind) => {
    expect(mediaKindOf({ mime, name })).toBe(kind);
  });
});

const texto = (id: string, text: string, timestamp = 1): ChatMessage => ({
  id,
  conversationId: "ana@q",
  from: "ana@q/d",
  direction: "in",
  type: "chat",
  timestamp,
  content: { kind: "text", text },
  encrypted: false,
});

describe("collectLinks", () => {
  test("links de todas as mensagens, mais recentes primeiro, sem repetir", () => {
    const links = collectLinks([
      texto("1", "veja https://example.com/doc e http://192.0.2.20:9090/", 1),
      texto("2", "de novo https://example.com/doc.", 2),
    ]);
    expect(links.map((l) => l.url)).toEqual([
      "https://example.com/doc",
      "http://192.0.2.20:9090/",
    ]);
    expect(links[0]?.messageId).toBe("2");
  });
});

describe("searchMessages", () => {
  const mensagens = [
    texto("1", "Reunião às 14h"),
    texto("2", "reuniao cancelada"),
    texto("3", "outra coisa"),
  ];

  test("ignora acento e maiúscula, devolve na ordem da conversa", () => {
    expect(searchMessages(mensagens, "REUNIÃO")).toEqual(["1", "2"]);
  });

  test("termo vazio não acha nada; figurinha e arquivo entram pelo nome", () => {
    expect(searchMessages(mensagens, "  ")).toEqual([]);
    const arquivo: ChatMessage = {
      ...texto("4", ""),
      content: {
        kind: "file",
        transferId: "s",
        name: "Contrato Final.pdf",
        size: 1,
        mime: "application/pdf",
      },
    };
    expect(searchMessages([...mensagens, arquivo], "contrato")).toEqual(["4"]);
  });
});
