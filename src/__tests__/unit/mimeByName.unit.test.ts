/** Tipo do arquivo solto na janela: o evento nativo só traz o caminho. Puro. */
import { describe, expect, test } from "bun:test";
import { fileNameOf, mimeByName } from "@core/transfer/mimeByName";

describe("mimeByName", () => {
  test.each([
    ["foto.PNG", "image/png"],
    ["video.mp4", "video/mp4"],
    ["nota.pdf", "application/pdf"],
    ["instalador.exe", "application/vnd.microsoft.portable-executable"],
    ["sem-extensao", "application/octet-stream"],
    ["planilha.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ])("%s → %s", (name, mime) => expect(mimeByName(name)).toBe(mime));
});

describe("fileNameOf", () => {
  test("Linux e Windows", () => {
    expect(fileNameOf("/home/marcos/Downloads/setup.exe")).toBe("setup.exe");
    expect(fileNameOf("C:\\Users\\Camila\\Desktop\\nota fiscal.pdf")).toBe("nota fiscal.pdf");
  });
});
