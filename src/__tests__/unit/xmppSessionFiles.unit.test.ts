/**
 * Arquivos na sessão: oferecer para um recurso conectado do contato e mandar por IBB; ao
 * receber, segurar a oferta até o usuário decidir e só aceitar IBB da oferta aprovada.
 * Conexão FALSA, sem rede.
 */
import { describe, expect, mock, test } from "bun:test";
import { parse } from "ltx";
import type { Element } from "@xmpp/xml";
import { IBB_NS, SI_NS } from "@core/xmpp/stanzas/fileTransfer";
import {
  createXmppSession,
  type IqSetHandler,
  type SessionSink,
  type XmppConnection,
} from "@core/xmpp/xmppSession";

const EU = "marcos@example.com";

const makeSink = () => {
  const noop = () => {};
  const sink: SessionSink = {
    onMessages: noop,
    onAlert: noop,
    onChatState: noop,
    onMarker: noop,
    onPresence: noop,
    onRoster: noop,
    onBookmarks: noop,
    onDeliveryError: noop,
    onReaction: noop,
    onRetraction: noop,
    onFileOffer: mock(noop),
    onFileProgress: mock(noop),
    onFileReceived: mock(noop),
  };
  return sink;
};

const makeConnection = (respond: (el: Element) => Element = () => parse(`<iq type="result"/>`)) => {
  const requests: Element[] = [];
  const handlers = new Map<string, IqSetHandler>();
  const connection: XmppConnection = {
    me: EU,
    send: async () => {},
    request: mock(async (el: Element) => {
      requests.push(el);
      return respond(el);
    }),
    onIqSet: (ns, name, handler) => void handlers.set(`${ns} ${name}`, handler),
  };
  const deliverIq = async (xmlText: string) => {
    const iq = parse(xmlText);
    const child = iq.getChildElements()[0]!;
    const reply = await handlers.get(`${child.getNS()} ${child.name}`)!(iq);
    return reply === true ? parse(`<iq type="result"/>`) : reply;
  };
  return { connection, requests, deliverIq };
};

const makeSession = (
  conn: ReturnType<typeof makeConnection>,
  sink = makeSink(),
  resources: Record<string, string[]> = {},
) =>
  createXmppSession({
    connection: conn.connection,
    sink,
    nick: "Marcos",
    capsVer: "v",
    clientsOf: () => [],
    lockOf: () => "auto",
    resourcesOf: (jid) => resources[jid] ?? [],
    newId: () => "sid-1",
  });

describe("sendFile", () => {
  test("espera o aceite por bastante tempo: o Spark só responde quando a pessoa clica", async () => {
    const conn = makeConnection();
    const session = makeSession(conn, makeSink(), { "ana@q": ["ana@q/spark"] });
    await session.sendFile({
      conversationId: "ana@q",
      name: "a",
      mime: "x",
      bytes: new Uint8Array(1),
    });
    const [chamadaDaOferta] = (conn.connection.request as ReturnType<typeof mock>).mock.calls;
    expect(chamadaDaOferta?.[1]).toBeGreaterThanOrEqual(10 * 60_000);
  });

  test("oferece ao recurso conectado e manda por IBB depois do aceite", async () => {
    const conn = makeConnection();
    const session = makeSession(conn, makeSink(), { "ana@q": ["ana@q/dino"] });
    await session.sendFile({
      conversationId: "ana@q",
      name: "a.txt",
      mime: "text/plain",
      bytes: new Uint8Array(5),
    });

    const [offer, ...ibb] = conn.requests;
    expect(offer?.attrs.to).toBe("ana@q/dino");
    expect(offer?.getChild("si", SI_NS)?.attrs.id).toBe("sid-1");
    expect(ibb.map((el) => el.getChildElements()[0]?.name)).toEqual(["open", "data", "close"]);
  });

  test("sem ninguém conectado não dá para mandar arquivo", async () => {
    const session = makeSession(makeConnection());
    expect(
      session.sendFile({ conversationId: "ana@q", name: "a", mime: "x", bytes: new Uint8Array(1) }),
    ).rejects.toThrow("O contato precisa estar conectado para receber arquivos.");
  });

  test("recusa no primeiro recurso tenta o próximo", async () => {
    const conn = makeConnection((el) => {
      if (el.attrs.to === "ana@q/spark" && el.getChild("si", SI_NS)) throw new Error("forbidden");
      return parse(`<iq type="result"/>`);
    });
    const session = makeSession(conn, makeSink(), { "ana@q": ["ana@q/spark", "ana@q/dino"] });
    await session.sendFile({
      conversationId: "ana@q",
      name: "a",
      mime: "x",
      bytes: new Uint8Array(1),
    });
    expect(conn.requests.filter((r) => r.getChild("si", SI_NS)).map((r) => r.attrs.to)).toEqual([
      "ana@q/spark",
      "ana@q/dino",
    ]);
  });
});

const OFERTA = `<iq type="set" id="o1" from="bia@q/spark"><si xmlns="${SI_NS}" id="sx" mime-type="image/png" profile="http://jabber.org/protocol/si/profile/file-transfer"><file xmlns="http://jabber.org/protocol/si/profile/file-transfer" name="print.png" size="3"/><feature xmlns="http://jabber.org/protocol/feature-neg"><x xmlns="jabber:x:data" type="form"><field var="stream-method"><option><value>${IBB_NS}</value></option></field></x></feature></si></iq>`;

describe("recebimento", () => {
  test("a oferta espera a decisão; aceitando, o IBB monta e entrega o arquivo", async () => {
    const sink = makeSink();
    const conn = makeConnection();
    const session = makeSession(conn, sink);

    const resposta = conn.deliverIq(OFERTA);
    expect(sink.onFileOffer).toHaveBeenCalledWith(
      expect.objectContaining({ sid: "sx", name: "print.png", from: "bia@q/spark" }),
    );
    session.respondToOffer("sx", true);
    expect((await resposta).getChild("feature")).toBeDefined();

    expect(
      (
        await conn.deliverIq(
          `<iq type="set" from="bia@q/spark"><open xmlns="${IBB_NS}" sid="sx" block-size="4096"/></iq>`,
        )
      ).name,
    ).not.toBe("error");
    await conn.deliverIq(
      `<iq type="set" from="bia@q/spark"><data xmlns="${IBB_NS}" sid="sx" seq="0">AQID</data></iq>`,
    );
    await conn.deliverIq(
      `<iq type="set" from="bia@q/spark"><close xmlns="${IBB_NS}" sid="sx"/></iq>`,
    );
    expect(sink.onFileReceived).toHaveBeenCalledWith("sx", new Uint8Array([1, 2, 3]));
  });

  test("aceite automático de dentro do próprio aviso funciona (regressão: a oferta ficava pendurada)", async () => {
    const conn = makeConnection();
    const sink = makeSink();
    const session = makeSession(conn, sink);
    sink.onFileOffer = (offer) => session.respondToOffer(offer.sid, true);
    const resposta = await conn.deliverIq(OFERTA);
    expect(resposta.name).toBe("si");
  });

  test("recusar responde erro e o IBB dessa oferta não abre", async () => {
    const conn = makeConnection();
    const session = makeSession(conn);
    const resposta = conn.deliverIq(OFERTA);
    session.respondToOffer("sx", false);
    expect((await resposta).name).toBe("error");
    expect(
      (
        await conn.deliverIq(
          `<iq type="set" from="bia@q/spark"><open xmlns="${IBB_NS}" sid="sx" block-size="4096"/></iq>`,
        )
      ).name,
    ).toBe("error");
  });
});
