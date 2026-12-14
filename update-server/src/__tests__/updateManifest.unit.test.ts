/**
 * Manifesto do updater do Tauri (`latest.json`): qual instalador vale para cada plataforma, com a
 * assinatura e o endereço de onde o app baixa.
 */
import { describe, expect, test } from "bun:test";
import { baseUrlOf, buildUpdateManifest } from "@update-server/updateManifest";

const BASE = "http://192.0.2.8:44412/";

describe("buildUpdateManifest", () => {
  test("rpm vale para o Linux instalado por rpm; o setup do NSIS para o Windows", () => {
    const manifest = buildUpdateManifest({
      version: "0.2.0",
      notes: "Correções",
      pubDate: "2026-12-14T12:00:00.000Z",
      baseUrl: BASE,
      artifacts: [
        { fileName: "Fagulha-0.2.0-1.x86_64.rpm", signature: "sig-rpm" },
        { fileName: "Fagulha_0.2.0_x64-setup.exe", signature: "sig-exe" },
      ],
    });

    expect(manifest).toEqual({
      version: "0.2.0",
      notes: "Correções",
      pub_date: "2026-12-14T12:00:00.000Z",
      platforms: {
        "linux-x86_64-rpm": { signature: "sig-rpm", url: `${BASE}Fagulha-0.2.0-1.x86_64.rpm` },
        "windows-x86_64-nsis": { signature: "sig-exe", url: `${BASE}Fagulha_0.2.0_x64-setup.exe` },
        "windows-x86_64": { signature: "sig-exe", url: `${BASE}Fagulha_0.2.0_x64-setup.exe` },
      },
    });
  });

  test("nome com espaço ou acento vira URL válida", () => {
    const manifest = buildUpdateManifest({
      version: "1.0.0",
      notes: "",
      pubDate: "2026-12-14T12:00:00.000Z",
      baseUrl: BASE,
      artifacts: [{ fileName: "Fagulha Ação_1.0.0_x64-setup.exe", signature: "s" }],
    });
    expect(manifest.platforms["windows-x86_64-nsis"]?.url).toBe(
      `${BASE}Fagulha%20A%C3%A7%C3%A3o_1.0.0_x64-setup.exe`,
    );
  });

  test("arquivo que não é instalador fica de fora", () => {
    const manifest = buildUpdateManifest({
      version: "1.0.0",
      notes: "",
      pubDate: "2026-12-14T12:00:00.000Z",
      baseUrl: BASE,
      artifacts: [
        { fileName: "Fagulha-1.0.0-1.x86_64.rpm", signature: "s" },
        { fileName: "LEIAME.txt", signature: "s" },
      ],
    });
    expect(Object.keys(manifest.platforms)).toEqual(["linux-x86_64-rpm"]);
  });

  test("sem nenhum instalador reconhecido não gera manifesto", () => {
    expect(() =>
      buildUpdateManifest({
        version: "1.0.0",
        notes: "",
        pubDate: "2026-12-14T12:00:00.000Z",
        baseUrl: BASE,
        artifacts: [{ fileName: "LEIAME.txt", signature: "s" }],
      }),
    ).toThrow("Nenhum instalador");
  });
});

describe("baseUrlOf", () => {
  test("a pasta do latest.json é de onde saem os instaladores", () => {
    expect(baseUrlOf("http://192.0.2.8:44412/latest.json")).toBe(BASE);
    expect(baseUrlOf("http://exemplo/fagulha/latest.json")).toBe("http://exemplo/fagulha/");
  });
});
