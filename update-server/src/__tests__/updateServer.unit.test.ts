/**
 * Servidor de atualização: serve o `latest.json` e os instaladores para a rede e recebe o upload
 * do GitHub Actions, só com a chave. Roda contra uma pasta temporária, sem abrir porta.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUpdateServer } from "@update-server/updateServer";

const KEY = "chave-de-teste";
let dataDir = "";

beforeEach(() => void (dataDir = mkdtempSync(join(tmpdir(), "fagulha-updates-"))));
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

const request = (path: string, init?: RequestInit) =>
  createUpdateServer({ dataDir, uploadKey: KEY }).fetch(
    new Request(`http://servidor${path}`, init),
  );

const upload = (name: string, body: string, key = KEY) =>
  request(`/${name}`, { method: "PUT", body, headers: { authorization: `Bearer ${key}` } });

describe("download", () => {
  test("arquivo enviado volta igual", async () => {
    await upload("Fagulha_0.2.0_x64-setup.exe", "binario");
    const response = await request("/Fagulha_0.2.0_x64-setup.exe");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("binario");
  });

  test("latest.json nunca fica em cache", async () => {
    await upload("latest.json", `{"version":"0.2.0"}`);
    const response = await request("/latest.json");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(await response.json()).toEqual({ version: "0.2.0" });
  });

  test("arquivo que não existe é 404", async () => {
    expect((await request("/latest.json")).status).toBe(404);
  });

  test("caminho para fora da pasta é recusado", async () => {
    expect((await request("/..%2Fsegredo")).status).toBe(400);
  });

  test("saúde responde sem arquivo nenhum", async () => {
    expect((await request("/health")).status).toBe(200);
  });
});

describe("upload", () => {
  test("sem a chave certa não grava", async () => {
    expect((await upload("latest.json", "{}", "errada")).status).toBe(401);
    expect((await request("/latest.json", { method: "PUT", body: "{}" })).status).toBe(401);
    expect((await request("/latest.json")).status).toBe(404);
  });

  test("nome com barra, ponto no começo ou vazio é recusado", async () => {
    for (const name of ["..%2Fx", ".env", "a%2Fb"])
      expect((await upload(name, "x")).status).toBe(400);
  });

  test("envio novo troca o anterior", async () => {
    await upload("latest.json", `{"version":"0.2.0"}`);
    expect((await upload("latest.json", `{"version":"0.3.0"}`)).status).toBe(201);
    expect(await (await request("/latest.json")).json()).toEqual({ version: "0.3.0" });
  });

  test("servidor sem chave configurada não aceita upload", async () => {
    const server = createUpdateServer({ dataDir, uploadKey: "" });
    const response = await server.fetch(
      new Request("http://servidor/latest.json", {
        method: "PUT",
        body: "{}",
        headers: { authorization: "Bearer " },
      }),
    );
    expect(response.status).toBe(401);
  });
});

describe("rota pública (Cloudflare)", () => {
  const PUBLIC = { "cf-connecting-ip": "203.0.113.9" };

  test("não entrega arquivo: instalador só sai pela rede interna", async () => {
    await upload("latest.json", "{}");
    expect((await request("/latest.json", { headers: PUBLIC })).status).toBe(404);
  });

  test("aceita o upload com a chave", async () => {
    const response = await request("/latest.json", {
      method: "PUT",
      body: "{}",
      headers: { ...PUBLIC, authorization: `Bearer ${KEY}` },
    });
    expect(response.status).toBe(201);
  });
});

test("outro método é 405", async () => {
  expect((await request("/latest.json", { method: "DELETE" })).status).toBe(405);
});
