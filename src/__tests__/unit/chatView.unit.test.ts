/**
 * Regras de exibição: blocos de código (mesma regex do Dino), agrupamento da linha do tempo,
 * contatos por presença e clientes de cada contato. Puro, sem React.
 */
import { describe, expect, test } from "bun:test";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { splitCodeBlocks } from "@core/chat/textSegments";
import { buildTimeline } from "@core/chat/timeline";
import {
  applyContactPresence,
  findClientsOf,
  groupContacts,
  rankContacts,
  summarizePresence,
  type PresenceMap,
} from "@core/chat/contacts";

describe("splitCodeBlocks", () => {
  test("texto, bloco com linguagem e texto depois", () => {
    expect(splitCodeBlocks("veja:\n```ts\nconst a = 1;\n```\nok?")).toEqual([
      { kind: "text", text: "veja:\n" },
      { kind: "code", lang: "ts", code: "const a = 1;\n" },
      { kind: "text", text: "\nok?" },
    ]);
  });

  test("bloco sem linguagem", () => {
    expect(splitCodeBlocks("```\nx\n```")).toEqual([{ kind: "code", lang: "", code: "x\n" }]);
  });

  test("crase sem quebra de linha não é bloco (igual ao Dino)", () => {
    expect(splitCodeBlocks("use ```npm i``` aqui")).toEqual([
      { kind: "text", text: "use ```npm i``` aqui" },
    ]);
  });
});

const msg = (
  id: string,
  from: string,
  ts: number,
  direction: "in" | "out" = "in",
): ChatMessage => ({
  id,
  conversationId: "ana@q",
  from,
  direction,
  type: "chat",
  timestamp: ts,
  content: { kind: "text", text: id },
  encrypted: false,
});

describe("buildTimeline", () => {
  const dia1 = Date.UTC(2026, 11, 10, 15, 0);
  const dia2 = Date.UTC(2026, 11, 11, 15, 0);

  test("separador de dia e agrupamento de mensagens seguidas do mesmo remetente", () => {
    const itens = buildTimeline(
      [
        msg("a", "ana@q/d", dia1),
        msg("b", "ana@q/d", dia1 + 60_000),
        msg("c", "eu", dia1 + 120_000, "out"),
        msg("d", "eu", dia2, "out"),
      ],
      { timeZone: "America/Campo_Grande" },
    );
    expect(
      itens.map((i) =>
        i.kind === "day"
          ? `dia:${i.label}`
          : `${i.message.id}:${i.first ? "1" : "-"}${i.last ? "u" : "-"}`,
      ),
    ).toEqual(["dia:10/12/2026", "a:1-", "b:-u", "c:1u", "dia:11/12/2026", "d:1u"]);
  });

  test("intervalo maior que 5 minutos quebra o grupo", () => {
    const itens = buildTimeline([msg("a", "x", dia1), msg("b", "x", dia1 + 6 * 60_000)], {
      timeZone: "UTC",
    });
    expect(
      itens.filter((i) => i.kind === "message").map((i) => i.kind === "message" && i.first),
    ).toEqual([true, true]);
  });
});

describe("contatos", () => {
  const presencas: PresenceMap = {
    "ana@q": {
      dino: { show: "dnd", capsNode: "https://dino.im" },
      spark: { show: "online", capsNode: "http://www.igniterealtime.org/projects/smack" },
    },
    "bia@q": { fag: { show: "away", capsNode: "https://github.com/mateusseiboth/fagulha" } },
  };

  test("presença resumida pega o recurso mais disponível", () => {
    expect(summarizePresence(presencas, "ana@q")).toBe("online");
    expect(summarizePresence(presencas, "bia@q")).toBe("away");
    expect(summarizePresence(presencas, "caio@q")).toBe("offline");
  });

  test("clientes de cada recurso; sem ninguém online usa o último cliente conhecido", () => {
    expect(findClientsOf(presencas, "ana@q", {})).toEqual(["dino", "spark"]);
    expect(findClientsOf(presencas, "caio@q", { "caio@q": "dino" })).toEqual(["dino"]);
    expect(findClientsOf(presencas, "duda@q", {})).toEqual([]);
  });

  test("ordena disponível, ausente, offline e por nome dentro de cada faixa", () => {
    const ordem = rankContacts(
      [
        { jid: "caio@q", name: "Caio", subscription: "both", groups: [] },
        { jid: "bia@q", name: "Bia", subscription: "both", groups: [] },
        { jid: "ana@q", name: "Ana", subscription: "both", groups: [] },
        { jid: "abel@q", name: "Abel", subscription: "both", groups: [] },
      ],
      presencas,
    );
    expect(ordem.map((c) => c.name)).toEqual(["Ana", "Bia", "Abel", "Caio"]);
  });
});

describe("applyContactPresence", () => {
  test("recurso entra, muda e sai; o cliente fica lembrado para quando o contato estiver offline", () => {
    const entrou = applyContactPresence(
      { presences: {}, lastKnown: {} },
      {
        kind: "presence",
        jid: "ana@q",
        resource: "dino",
        show: "online",
        capsNode: "https://dino.im",
      },
    );
    expect(entrou.presences["ana@q"]?.dino?.show).toBe("online");
    expect(entrou.lastKnown["ana@q"]).toBe("dino");

    const saiu = applyContactPresence(entrou, {
      kind: "presence",
      jid: "ana@q",
      resource: "dino",
      show: "offline",
    });
    expect(saiu.presences["ana@q"]).toEqual({});
    expect(saiu.lastKnown["ana@q"]).toBe("dino");
  });

  test("cliente desconhecido não apaga o que já se sabia", () => {
    const s = applyContactPresence(
      { presences: {}, lastKnown: { "ana@q": "dino" } },
      { kind: "presence", jid: "ana@q", resource: "x", show: "online" },
    );
    expect(s.lastKnown["ana@q"]).toBe("dino");
  });
});

describe("groupContacts", () => {
  test("contato em dois grupos aparece nos dois; sem grupo vai para 'Sem grupo'", () => {
    const grupos = groupContacts([
      { jid: "a", groups: ["Suporte", "Dev"] },
      { jid: "b", groups: [] },
    ]);
    expect(grupos.map(([g, cs]) => [g, cs.map((c) => c.jid)])).toEqual([
      ["Dev", ["a"]],
      ["Sem grupo", ["b"]],
      ["Suporte", ["a"]],
    ]);
  });
});
