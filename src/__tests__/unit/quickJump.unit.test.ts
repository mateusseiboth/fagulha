/**
 * Recursos da lista e do atalho: Ctrl+J (achar contato ou sala), conversa fixada no topo, lembrete
 * de mensagem, ficha do contato (vCard) e troca de senha (XEP-0077). Puro, sem React.
 */
import { describe, expect, test } from "bun:test";
import { parse } from "ltx";
import { sortConversations, type Conversation } from "@core/chat/conversationReducer";
import { buildSwitcherEntries, findSwitcherEntries } from "@core/chat/quickSwitcher";
import { REMINDER_OPTIONS, splitDue } from "@core/chat/reminders";
import { buildPasswordChange } from "@core/xmpp/stanzas/register";
import { parseVcardInfo } from "@core/xmpp/stanzas/vcard";

const conversa = (id: string, lastTimestamp: number): Conversation => ({
  id,
  kind: "direct",
  unread: 0,
  lastTimestamp,
});

describe("Ctrl+J", () => {
  const entries = buildSwitcherEntries({
    roster: [
      { jid: "joao@q", name: "João Silva", subscription: "both", groups: [] },
      { jid: "ana@q", name: "Ana Souza", subscription: "both", groups: [] },
      { jid: "silvia@q", name: "Sílvia Ramos", subscription: "both", groups: [] },
    ],
    bookmarks: [{ room: "suporte@c", name: "Suporte", autojoin: true }],
    conversations: {
      "ana@q": conversa("ana@q", 50),
      "silvia@q": conversa("silvia@q", 90),
      "externo@x": conversa("externo@x", 10),
    },
  });

  test("sem texto mostra as conversas mais recentes primeiro", () => {
    expect(findSwitcherEntries(entries, "").map((e) => e.id)).toEqual([
      "silvia@q",
      "ana@q",
      "externo@x",
    ]);
  });

  test("ignora acento e maiúscula; começo do nome vem antes de começo de palavra", () => {
    expect(findSwitcherEntries(entries, "silv").map((e) => e.id)).toEqual(["silvia@q", "joao@q"]);
  });

  test("acha sala e contato fora da lista pelo usuário", () => {
    expect(findSwitcherEntries(entries, "sup")[0]).toMatchObject({
      id: "suporte@c",
      kind: "group",
      name: "Suporte",
    });
    expect(findSwitcherEntries(entries, "extern")[0]?.id).toBe("externo@x");
  });
});

describe("fixar conversa", () => {
  test("fixadas ficam em cima, cada grupo pela mais recente", () => {
    const lista = {
      a: conversa("a", 30),
      b: conversa("b", 10),
      c: conversa("c", 20),
      d: conversa("d", 40),
    };
    expect(sortConversations(lista, { b: true, c: true }).map((c) => c.id)).toEqual([
      "c",
      "b",
      "d",
      "a",
    ]);
  });
});

describe("lembretes", () => {
  const agora = new Date(2026, 11, 11, 14, 30);
  const por = (id: string) => REMINDER_OPTIONS.find((o) => o.id === id)!;

  test("prazos a partir de agora; amanhã é às 9h", () => {
    expect(por("20min").dueAt(agora)).toBe(agora.getTime() + 20 * 60_000);
    expect(por("1h").dueAt(agora)).toBe(agora.getTime() + 3_600_000);
    expect(por("tomorrow").dueAt(agora)).toBe(new Date(2026, 11, 12, 9, 0).getTime());
  });

  test("separa os vencidos dos que ainda vão tocar", () => {
    const { due, pending } = splitDue([{ dueAt: 100 }, { dueAt: 300 }], 200);
    expect(due).toEqual([{ dueAt: 100 }]);
    expect(pending).toEqual([{ dueAt: 300 }]);
  });
});

describe("ficha do contato", () => {
  test("lê nome, cargo, setor, e-mails e telefones do vCard", () => {
    const iq = parse(`<iq type="result"><vCard xmlns="vcard-temp">
      <FN>Ana Souza</FN><NICKNAME>aninha</NICKNAME><TITLE>Analista</TITLE>
      <ORG><ORGNAME>Empresa</ORGNAME><ORGUNIT>Suporte</ORGUNIT></ORG>
      <EMAIL><INTERNET/><WORK/><USERID>ana@example.com</USERID></EMAIL>
      <TEL><WORK/><VOICE/><NUMBER>(65) 3333-0000</NUMBER></TEL>
      <TEL><CELL/><NUMBER>(65) 99999-0000</NUMBER></TEL>
      <TEL><HOME/><NUMBER></NUMBER></TEL>
    </vCard></iq>`);
    expect(parseVcardInfo(iq)).toEqual({
      fullName: "Ana Souza",
      nickname: "aninha",
      title: "Analista",
      organization: "Empresa",
      unit: "Suporte",
      emails: ["ana@example.com"],
      phones: [
        { label: "Trabalho", number: "(65) 3333-0000" },
        { label: "Celular", number: "(65) 99999-0000" },
      ],
    });
  });

  test("vCard vazio não quebra", () => {
    expect(parseVcardInfo(parse(`<iq type="result"/>`))).toEqual({ emails: [], phones: [] });
  });
});

describe("troca de senha", () => {
  test("XEP-0077 para o domínio com usuário e senha nova", () => {
    const iq = buildPasswordChange({ domain: "q", username: "marcos", password: "nova" });
    expect(iq.attrs).toMatchObject({ type: "set", to: "q" });
    const query = iq.getChild("query", "jabber:iq:register");
    expect(query?.getChildText("username")).toBe("marcos");
    expect(query?.getChildText("password")).toBe("nova");
  });
});
