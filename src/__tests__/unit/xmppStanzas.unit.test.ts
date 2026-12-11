/**
 * Stanzas de presença, contatos (roster), histórico (MAM), salas e a escolha do SASL.
 * XML puro, sem conexão.
 */
import { describe, expect, test } from "bun:test";
import { parse } from "ltx";
import { pickSaslMechanism } from "@core/xmpp/sasl";
import { buildPresence, parsePresence } from "@core/xmpp/stanzas/presence";
import { buildRosterQuery, parseRoster } from "@core/xmpp/stanzas/roster";
import { buildMamQuery, parseMamFin } from "@core/xmpp/stanzas/mam";
import { buildRoomJoin, parseBookmarks } from "@core/xmpp/stanzas/muc";

describe("pickSaslMechanism", () => {
  test("usa SCRAM-SHA-1 e nunca PLAIN: sem TLS o PLAIN expõe a senha", () => {
    expect(pickSaslMechanism(["PLAIN", "SCRAM-SHA-1", "DIGEST-MD5"])).toBe("SCRAM-SHA-1");
    expect(() => pickSaslMechanism(["PLAIN"])).toThrow("Servidor não oferece login seguro.");
  });
});

describe("buildPresence", () => {
  test("disponível com status, prioridade e caps do Fagulha", () => {
    const el = buildPresence(
      { show: "online", status: "No escritório", auto: false },
      { capsVer: "abc" },
    );
    expect(el.getChild("show")).toBeUndefined();
    expect(el.getChildText("status")).toBe("No escritório");
    // Prioridade igual à do Dino: com prioridade maior, uma sessão do Fagulha (ou uma sessão
    // fantasma esperando retomada) passava a receber sozinha o que era para todos os aparelhos.
    expect(el.getChildText("priority")).toBe("0");
    expect(el.getChild("c", "http://jabber.org/protocol/caps")?.attrs).toMatchObject({
      node: "https://github.com/mateusseiboth/fagulha",
      ver: "abc",
      hash: "sha-1",
    });
  });

  test("ausente automático leva show away e o idle (XEP-0319)", () => {
    const el = buildPresence(
      { show: "away", auto: true, idleSince: "2026-12-11T14:58:00.000Z" },
      { capsVer: "abc" },
    );
    expect(el.getChildText("show")).toBe("away");
    expect(el.getChild("idle", "urn:xmpp:idle:1")?.attrs.since).toBe("2026-12-11T14:58:00.000Z");
  });
});

describe("parsePresence", () => {
  test("contato ocupado no Dino", () => {
    const el = parse(
      `<presence from="ana@q/dino"><show>dnd</show><status>Reunião</status>` +
        `<c xmlns="http://jabber.org/protocol/caps" node="https://dino.im" ver="x" hash="sha-1"/></presence>`,
    );
    expect(parsePresence(el)).toEqual({
      kind: "presence",
      jid: "ana@q",
      resource: "dino",
      show: "dnd",
      status: "Reunião",
      capsNode: "https://dino.im",
    });
  });

  test("saiu", () => {
    expect(parsePresence(parse(`<presence from="ana@q/dino" type="unavailable"/>`))).toEqual({
      kind: "presence",
      jid: "ana@q",
      resource: "dino",
      show: "offline",
    });
  });

  test("pedido de amizade", () => {
    expect(parsePresence(parse(`<presence from="novo@q" type="subscribe"/>`))).toEqual({
      kind: "subscribe",
      jid: "novo@q",
    });
  });

  test("presença de sala vira ocupante", () => {
    const el = parse(
      `<presence from="dev@conference.q/Bia"><x xmlns="http://jabber.org/protocol/muc#user"><item affiliation="member" role="participant" jid="bia@q/spark"/></x></presence>`,
    );
    expect(parsePresence(el)).toEqual({
      kind: "occupant",
      room: "dev@conference.q",
      nick: "Bia",
      jid: "bia@q",
      show: "online",
    });
  });
});

describe("roster", () => {
  test("pede a lista e lê contatos com grupos", () => {
    expect(buildRosterQuery().getChild("query", "jabber:iq:roster")).toBeDefined();
    const iq = parse(
      `<iq type="result"><query xmlns="jabber:iq:roster" ver="7">` +
        `<item jid="ana@q" name="Ana" subscription="both"><group>Dev</group></item>` +
        `<item jid="bia@q" subscription="to"/></query></iq>`,
    );
    expect(parseRoster(iq)).toEqual([
      { jid: "ana@q", name: "Ana", subscription: "both", groups: ["Dev"] },
      { jid: "bia@q", name: "bia", subscription: "to", groups: [] },
    ]);
  });
});

describe("roster duplicado", () => {
  test("o Openfire repete o contato que está em dois grupos compartilhados: vira um só, com os dois grupos", () => {
    const iq = parse(
      `<iq type="result"><query xmlns="jabber:iq:roster">` +
        `<item jid="ana@q" name="Ana" subscription="both"><group>Dev</group></item>` +
        `<item jid="ana@q" name="Ana" subscription="both"><group>Suporte</group></item></query></iq>`,
    );
    expect(parseRoster(iq)).toEqual([
      { jid: "ana@q", name: "Ana", subscription: "both", groups: ["Dev", "Suporte"] },
    ]);
  });
});

describe("MAM", () => {
  test("consulta a conversa com um contato, de trás para frente", () => {
    const el = buildMamQuery({ queryId: "q1", with: "ana@q", before: "srv-9", max: 30 });
    const query = el.getChild("query", "urn:xmpp:mam:2");
    expect(query?.attrs.queryid).toBe("q1");
    const fields = query?.getChild("x", "jabber:x:data")?.getChildren("field") ?? [];
    expect(fields.map((f) => [f.attrs.var, f.getChildText("value")])).toEqual([
      ["FORM_TYPE", "urn:xmpp:mam:2"],
      ["with", "ana@q"],
    ]);
    const rsm = query?.getChild("set", "http://jabber.org/protocol/rsm");
    expect(rsm?.getChildText("max")).toBe("30");
    expect(rsm?.getChildText("before")).toBe("srv-9");
  });

  test("consulta de sala vai para a sala e sem filtro 'with'", () => {
    const el = buildMamQuery({ queryId: "q2", room: "dev@conference.q", max: 50 });
    expect(el.attrs.to).toBe("dev@conference.q");
    const fields =
      el
        .getChild("query", "urn:xmpp:mam:2")
        ?.getChild("x", "jabber:x:data")
        ?.getChildren("field") ?? [];
    expect(fields.map((f) => f.attrs.var)).toEqual(["FORM_TYPE"]);
    expect(
      el
        .getChild("query", "urn:xmpp:mam:2")
        ?.getChild("set", "http://jabber.org/protocol/rsm")
        ?.getChild("before"),
    ).toBeDefined();
  });

  test("lê o fim da página", () => {
    const iq = parse(
      `<iq type="result"><fin xmlns="urn:xmpp:mam:2" complete="true"><set xmlns="http://jabber.org/protocol/rsm"><first>a</first><last>b</last></set></fin></iq>`,
    );
    expect(parseMamFin(iq)).toEqual({ complete: true, first: "a", last: "b" });
  });
});

describe("salas", () => {
  test("entrar pede histórico zero (o histórico vem pelo MAM)", () => {
    const el = buildRoomJoin({ room: "dev@conference.q", nick: "Marcos" });
    expect(el.attrs.to).toBe("dev@conference.q/Marcos");
    expect(
      el.getChild("x", "http://jabber.org/protocol/muc")?.getChild("history")?.attrs.maxstanzas,
    ).toBe("0");
  });

  test("lê favoritos antigos (Spark) e novos (Dino)", () => {
    const legacy = parse(
      `<iq type="result"><query xmlns="jabber:iq:private"><storage xmlns="storage:bookmarks">` +
        `<conference jid="dev@conference.q" name="Dev" autojoin="true"><nick>Marcos</nick></conference></storage></query></iq>`,
    );
    const bookmarks2 = parse(
      `<iq type="result"><pubsub xmlns="http://jabber.org/protocol/pubsub"><items node="urn:xmpp:bookmarks:1">` +
        `<item id="sup@conference.q"><conference xmlns="urn:xmpp:bookmarks:1" name="Suporte" autojoin="1"/></item></items></pubsub></iq>`,
    );
    expect([...parseBookmarks(legacy), ...parseBookmarks(bookmarks2)]).toEqual([
      { room: "dev@conference.q", name: "Dev", autojoin: true, nick: "Marcos" },
      { room: "sup@conference.q", name: "Suporte", autojoin: true },
    ]);
  });
});

describe("MAM por tempo", () => {
  test("filtro 'end' para pular uma rajada arquivada no mesmo segundo", () => {
    const el = buildMamQuery({
      queryId: "q",
      with: "ana@q",
      end: "2026-12-11T15:36:43.000Z",
      max: 50,
    });
    const fields =
      el
        .getChild("query", "urn:xmpp:mam:2")
        ?.getChild("x", "jabber:x:data")
        ?.getChildren("field") ?? [];
    expect(fields.map((f) => [f.attrs.var, f.getChildText("value")])).toEqual([
      ["FORM_TYPE", "urn:xmpp:mam:2"],
      ["with", "ana@q"],
      ["end", "2026-12-11T15:36:43.000Z"],
    ]);
  });
});
