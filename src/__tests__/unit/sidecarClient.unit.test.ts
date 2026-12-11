/**
 * Cliente do sidecar (WhatsApp/Telegram): JSON Lines no stdin/stdout, conforme
 * docs/sidecar-protocol.md. Transporte FALSO, sem processo.
 */
import { describe, expect, test } from "bun:test";
import {
  createSidecarClient,
  SidecarError,
  type SidecarTransport,
} from "@core/sidecar/sidecarClient";

const makeTransport = () => {
  const written: string[] = [];
  let push: (chunk: string) => void = () => {};
  const transport: SidecarTransport = {
    write: async (line) => void written.push(line),
    onOutput: (cb) => void (push = cb),
  };
  return { transport, written, emit: (chunk: string) => push(chunk) };
};

describe("createSidecarClient", () => {
  test("pede com id e resolve com o result da linha de resposta", async () => {
    const t = makeTransport();
    const client = createSidecarClient(t.transport, { newId: () => "r1" });
    const resposta = client.request("whatsapp.status");
    expect(JSON.parse(t.written[0]!)).toEqual({ id: "r1", method: "whatsapp.status" });
    expect(t.written[0]!.endsWith("\n")).toBe(true);
    t.emit(`{"id":"r1","result":{"state":"disconnected"}}\n`);
    expect(await resposta).toEqual({ state: "disconnected" });
  });

  test("erro vira SidecarError com o código e a mensagem de tela", async () => {
    const t = makeTransport();
    const client = createSidecarClient(t.transport, { newId: () => "r2" });
    const resposta = client.request("whatsapp.messages.send", { chatId: "x", text: "oi" });
    t.emit(`{"id":"r2","error":{"code":"not_connected","message":"WhatsApp desconectado."}}\n`);
    const erro = await resposta.catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(SidecarError);
    expect(erro).toMatchObject({ code: "not_connected", message: "WhatsApp desconectado." });
  });

  test("linha chega picada em pedaços e várias linhas num pedaço só", async () => {
    const t = makeTransport();
    let n = 0;
    const client = createSidecarClient(t.transport, { newId: () => `r${++n}` });
    const a = client.request("telegram.status");
    const b = client.request("whatsapp.status");
    t.emit(`{"id":"r1","result":{"sta`);
    t.emit(`te":"connected"}}\n{"id":"r2","result":{"state":"pairing"}}\n`);
    expect(await a).toEqual({ state: "connected" });
    expect(await b).toEqual({ state: "pairing" });
  });

  test("eventos vão para quem assina; linha inválida é ignorada", () => {
    const t = makeTransport();
    const client = createSidecarClient(t.transport, { newId: () => "x" });
    const recebidos: unknown[] = [];
    client.onEvent((event, data) => recebidos.push([event, data]));
    t.emit(`lixo\n{"event":"whatsapp.qr","data":{"code":"2@abc"}}\n`);
    expect(recebidos).toEqual([["whatsapp.qr", { code: "2@abc" }]]);
  });

  test("processo caiu: quem esperava resposta recebe erro", async () => {
    const t = makeTransport();
    const client = createSidecarClient(t.transport, { newId: () => "r9" });
    const resposta = client.request("whatsapp.connect");
    client.failAll("O serviço de WhatsApp e Telegram parou. Abra o app de novo.");
    expect(resposta).rejects.toThrow("O serviço de WhatsApp e Telegram parou.");
  });
});
