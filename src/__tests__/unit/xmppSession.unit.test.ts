/**
 * Sessão XMPP: o que acontece ao conectar, ao receber, ao enviar (cadeado e resposta), ao pedir
 * histórico e na mensagem em massa. Conexão FALSA (sem rede): grava o que foi enviado e responde
 * IQs com XML pronto.
 */
import { describe, expect, mock, test } from "bun:test";
import { parse } from "ltx";
import type { Element } from "@xmpp/xml";
import { decryptDinoText } from "@core/dino/dinoCrypto";
import type { ClientFamily, LockSetting } from "@core/encryption/encryptionPolicy";
import { NS } from "@core/xmpp/namespaces";
import type { ChatMessage } from "@core/xmpp/stanzas/message";
import { createXmppSession, type SessionSink, type XmppConnection } from "@core/xmpp/xmppSession";

const EU = "marcos@example.com";

const makeSink = (): SessionSink & { messages: ChatMessage[] } => {
  const messages: ChatMessage[] = [];
  return {
    messages,
    onMessages: mock((list: ChatMessage[]) => void messages.push(...list)),
    onAlert: mock(() => {}),
    onChatState: mock(() => {}),
    onMarker: mock(() => {}),
    onPresence: mock(() => {}),
    onRoster: mock(() => {}),
    onBookmarks: mock(() => {}),
    onDeliveryError: mock(() => {}),
    onReaction: mock(() => {}),
    onRetraction: mock(() => {}),
    onVote: mock(() => {}),
  };
};

const RESPOSTAS_IQ: Record<string, string> = {
  [NS.ROSTER]: `<iq type="result"><query xmlns="${NS.ROSTER}"><item jid="ana@q" name="Ana" subscription="both"/></query></iq>`,
  [NS.PRIVATE]: `<iq type="result"><query xmlns="${NS.PRIVATE}"><storage xmlns="${NS.BOOKMARKS_LEGACY}"><conference jid="dev@conference.q" autojoin="true"/></storage></query></iq>`,
  [NS.PUBSUB]: `<iq type="result"><pubsub xmlns="${NS.PUBSUB}"><items node="${NS.BOOKMARKS2}"/></pubsub></iq>`,
};

const childNs = (el: Element) => el.getChildElements()[0]?.getNS() ?? "";

const makeConnection = (
  respond?: (el: Element, conn: XmppConnection) => Promise<Element | undefined>,
) => {
  const sent: Element[] = [];
  const requests: Element[] = [];
  const connection: XmppConnection = {
    me: EU,
    send: mock(async (el: Element) => void sent.push(el)),
    request: mock(async (el: Element) => {
      requests.push(el);
      const custom = await respond?.(el, connection);
      return custom ?? parse(RESPOSTAS_IQ[childNs(el)] ?? `<iq type="result"/>`);
    }),
  };
  return { connection, sent, requests };
};

const makeSession = (over: {
  connection?: XmppConnection;
  clients?: Record<string, ClientFamily[]>;
  lock?: LockSetting;
  sink?: ReturnType<typeof makeSink>;
}) => {
  const sink = over.sink ?? makeSink();
  const conn = makeConnection();
  let seq = 0;
  const session = createXmppSession({
    connection: over.connection ?? conn.connection,
    sink,
    nick: "Marcos",
    capsVer: "ver",
    clientsOf: (jid) => over.clients?.[jid] ?? [],
    lockOf: () => over.lock ?? "auto",
    newId: () => `id-${++seq}`,
    now: () => 5000,
  });
  return { session, sink, ...conn };
};

describe("start", () => {
  test("liga carbons, carrega contatos, publica presença e entra nas salas favoritas", async () => {
    const { session, sink, sent, requests } = makeSession({});
    await session.start({ show: "online", auto: false });

    expect(requests.map(childNs)).toEqual(
      expect.arrayContaining([NS.CARBONS, NS.ROSTER, NS.PRIVATE, NS.PUBSUB]),
    );
    expect(sink.onRoster).toHaveBeenCalledWith([
      { jid: "ana@q", name: "Ana", subscription: "both", groups: [] },
    ]);
    expect(sent.some((el) => el.is("presence") && !el.attrs.to)).toBe(true);
    expect(sent.some((el) => el.is("presence") && el.attrs.to === "dev@conference.q/Marcos")).toBe(
      true,
    );
  });
});

describe("handleStanza", () => {
  test("mensagem recebida vai para a tela", async () => {
    const { session, sink } = makeSession({});
    await session.handleStanza(
      parse(`<message from="ana@q/d" type="chat" id="r1"><body>oi</body></message>`),
    );
    expect(sink.messages.map((m) => m.id)).toEqual(["r1"]);
  });
});

describe("sendMessage", () => {
  test("entre quem usa criptografia, automático no Dino vai cifrado; a tela guarda o texto aberto", async () => {
    const { session, sent } = makeSession({
      clients: { "camila@example.com": ["dino"] },
    });
    const message = await session.sendMessage({
      conversationId: "camila@example.com",
      kind: "direct",
      content: { kind: "text", text: "oi" },
    });

    const body = sent.at(-1)?.getChildText("body") ?? "";
    expect(body.startsWith("dinoenc:v2:")).toBe(true);
    expect(await decryptDinoText(body)).toBe("oi");
    expect(message).toMatchObject({
      id: "id-1",
      direction: "out",
      encrypted: true,
      content: { kind: "text", text: "oi" },
    });
  });

  test("contato no Spark recebe aberto", async () => {
    const { session, sent } = makeSession({ clients: { "bia@q": ["spark"] } });
    await session.sendMessage({
      conversationId: "bia@q",
      kind: "direct",
      content: { kind: "text", text: "oi" },
    });
    expect(sent.at(-1)?.getChildText("body")).toBe("oi");
  });

  test("resposta cifra fallback e texto juntos, e o fallback é contado em caracteres", async () => {
    const { session, sent } = makeSession({ lock: "encrypted" });
    const original: ChatMessage = {
      id: "orig",
      conversationId: "ana@q",
      from: "ana@q/d",
      direction: "in",
      type: "chat",
      timestamp: 1,
      content: { kind: "text", text: "tudo bem? 🔥" },
      encrypted: true,
    };
    const message = await session.sendMessage({
      conversationId: "ana@q",
      kind: "direct",
      content: { kind: "text", text: "sim" },
      replyTo: original,
    });

    const el = sent.at(-1)!;
    expect(await decryptDinoText(el.getChildText("body") ?? "")).toBe("> tudo bem? 🔥\nsim");
    expect(el.getChild("reply", NS.REPLY)?.attrs).toMatchObject({ to: "ana@q/d", id: "orig" });
    expect(el.getChild("fallback", NS.FALLBACK)?.getChild("body")?.attrs.end).toBe("14");
    expect(message.replyTo).toEqual({ id: "orig", to: "ana@q/d", quote: "tudo bem? 🔥" });
  });

  test("em sala, a resposta usa o id que a sala deu", async () => {
    const { session, sent } = makeSession({});
    const original: ChatMessage = {
      id: "local",
      serverId: "room-1",
      conversationId: "dev@conference.q",
      from: "dev@conference.q/Bia",
      direction: "in",
      type: "groupchat",
      timestamp: 1,
      content: { kind: "text", text: "a" },
      encrypted: false,
    };
    await session.sendMessage({
      conversationId: "dev@conference.q",
      kind: "group",
      content: { kind: "text", text: "b" },
      replyTo: original,
    });
    expect(sent.at(-1)?.attrs.type).toBe("groupchat");
    expect(sent.at(-1)?.getChild("reply", NS.REPLY)?.attrs.id).toBe("room-1");
  });
});

describe("loadHistory", () => {
  test("resultados do MAM voltam para quem pediu, não para a tela", async () => {
    const sink = makeSink();
    const { connection } = makeConnection(async (el, conn) => {
      if (childNs(el) !== NS.MAM) return undefined;
      const queryId = el.getChild("query", NS.MAM)?.attrs.queryid;
      await session.handleStanza(
        parse(
          `<message from="${conn.me}"><result xmlns="${NS.MAM}" queryid="${queryId}" id="s1"><forwarded xmlns="${NS.FORWARD}">` +
            `<delay xmlns="${NS.DELAY}" stamp="2026-12-10T10:00:00Z"/><message xmlns="jabber:client" from="ana@q/d" to="${EU}" type="chat" id="h1"><body>velha</body></message>` +
            `</forwarded></result></message>`,
        ),
      );
      return parse(
        `<iq type="result"><fin xmlns="${NS.MAM}" complete="true"><set xmlns="${NS.RSM}"><first>s1</first></set></fin></iq>`,
      );
    });
    const { session } = makeSession({ connection, sink });

    const page = await session.loadHistory({ conversationId: "ana@q", kind: "direct" });
    expect(page).toMatchObject({ complete: true, messages: [{ id: "h1", serverId: "s1" }] });
    expect(sink.messages).toEqual([]);
  });
});

describe("sendToMany", () => {
  test("uma mensagem para cada destinatário, com o cadeado de cada conversa", async () => {
    const { session, sent } = makeSession({
      clients: { "camila@example.com": ["dino"], "bia@q": ["spark"] },
    });
    const result = await session.sendToMany({
      recipients: ["camila@example.com", "bia@q"],
      content: { kind: "text", text: "aviso geral" },
    });
    expect(result.failed).toEqual([]);
    expect(result.sent.map((m) => m.conversationId)).toEqual([
      "camila@example.com",
      "bia@q",
    ]);
    const [cifrado, aberto] = sent.filter((el) => el.getChild("body"));
    expect(cifrado?.attrs.to).toBe("camila@example.com");
    expect(cifrado?.getChildText("body")?.startsWith("dinoenc:v2:")).toBe(true);
    expect(aberto?.attrs.to).toBe("bia@q");
    expect(aberto?.getChildText("body")).toBe("aviso geral");
  });
});

describe("quem não usa criptografia", () => {
  test("manda aberto mesmo para quem decifra", async () => {
    const { connection, sent } = makeConnection();
    const { session } = makeSession({
      connection: { ...connection, me: "ana@example.com/fagulha" },
      clients: { "camila@example.com": ["fagulha"] },
      lock: "encrypted",
    });
    await session.sendMessage({
      conversationId: "camila@example.com",
      kind: "direct",
      content: { kind: "text", text: "oi" },
    });
    expect(sent.at(-1)?.getChildText("body")).toBe("oi");
  });
});

describe("atenção", () => {
  test("para o Spark vai só o buzz, sem corpo", async () => {
    const { session, sent } = makeSession({ clients: { "bia@q": ["spark"] } });
    await session.sendMessage({
      conversationId: "bia@q",
      kind: "direct",
      content: { kind: "event", event: "attention" },
    });
    expect(sent.at(-1)?.getChild("attention", "urn:xmpp:attention:0")).toBeDefined();
    expect(sent.at(-1)?.getChild("body")).toBeUndefined();
  });

  test("para o Dino vai o corpo cifrado e o buzz junto", async () => {
    const { session, sent } = makeSession({
      clients: { "camila@example.com": ["dino"] },
    });
    await session.sendMessage({
      conversationId: "camila@example.com",
      kind: "direct",
      content: { kind: "event", event: "attention" },
    });
    expect(await decryptDinoText(sent.at(-1)?.getChildText("body") ?? "")).toBe(
      "dinoevt:v2:attention",
    );
    expect(sent.at(-1)?.getChild("attention", "urn:xmpp:attention:0")).toBeDefined();
  });
});

describe("foto de perfil", () => {
  test("grava no meu vCard mantendo o nome e republica a presença com o hash novo", async () => {
    const { connection, requests, sent } = makeConnection(async (el) =>
      el.attrs.type === "get" && el.getChild("vCard", "vcard-temp")
        ? parse(`<iq type="result"><vCard xmlns="vcard-temp"><FN>Marcos</FN></vCard></iq>`)
        : undefined,
    );
    const { session } = makeSession({ connection });
    await session.start({ show: "online", auto: false });
    await session.publishAvatar({ mime: "image/png", data: "iVBORw0KGgo=" }, "hash-novo");

    const gravado = requests.find(
      (r) => r.attrs.type === "set" && r.getChild("vCard", "vcard-temp"),
    );
    expect(gravado?.getChild("vCard", "vcard-temp")?.getChildText("FN")).toBe("Marcos");
    expect(
      sent
        .filter((el) => el.is("presence") && !el.attrs.to)
        .at(-1)
        ?.getChild("x", "vcard-temp:x:update")
        ?.getChildText("photo"),
    ).toBe("hash-novo");
  });
});

describe("confirmações automáticas", () => {
  const recebida = (extra: string) =>
    parse(
      `<message from="ana@q/dino" to="${EU}/fag" type="chat" id="m5"><body>oi</body>${extra}</message>`,
    );

  test("mensagem marcável recebe o 'recebido' do chat marker", async () => {
    const { session, sent } = makeSession({});
    await session.handleStanza(recebida(`<markable xmlns="urn:xmpp:chat-markers:0"/>`));
    const marker = sent.find((el) => el.getChild("received", "urn:xmpp:chat-markers:0"));
    expect(marker?.attrs.to).toBe("ana@q/dino");
    expect(marker?.getChild("received", "urn:xmpp:chat-markers:0")?.attrs.id).toBe("m5");
  });

  test("pedido de recibo (Spark) recebe o recibo XEP-0184", async () => {
    const { session, sent } = makeSession({});
    await session.handleStanza(recebida(`<request xmlns="urn:xmpp:receipts"/>`));
    expect(
      sent
        .find((el) => el.getChild("received", "urn:xmpp:receipts"))
        ?.getChild("received", "urn:xmpp:receipts")?.attrs.id,
    ).toBe("m5");
  });

  test("carbon não gera confirmação (quem recebeu de verdade é o outro aparelho)", async () => {
    const { session, sent } = makeSession({});
    await session.handleStanza(
      parse(
        `<message from="${EU}" to="${EU}/fag"><received xmlns="urn:xmpp:carbons:2"><forwarded xmlns="urn:xmpp:forward:0">` +
          `<message xmlns="jabber:client" from="ana@q/d" to="${EU}/dino" type="chat" id="c1"><body>oi</body><markable xmlns="urn:xmpp:chat-markers:0"/><request xmlns="urn:xmpp:receipts"/></message></forwarded></received></message>`,
      ),
    );
    expect(sent).toHaveLength(0);
  });
});

describe("loadRecentMessages", () => {
  test("lê o arquivo inteiro (sem filtro de contato) de trás para frente, várias páginas", async () => {
    let pagina = 0;
    const consultas: Element[] = [];
    const { connection } = makeConnection(async (el) => {
      if (childNs(el) !== NS.MAM) return undefined;
      consultas.push(el);
      pagina += 1;
      return parse(
        `<iq type="result"><fin xmlns="${NS.MAM}" complete="${pagina === 2}"><set xmlns="${NS.RSM}"><first>p${pagina}</first></set></fin></iq>`,
      );
    });
    const { session } = makeSession({ connection });
    await session.loadRecentMessages({ pages: 5 });

    expect(consultas).toHaveLength(2);
    const campos = consultas[0]
      ?.getChild("query", NS.MAM)
      ?.getChild("x", "jabber:x:data")
      ?.getChildren("field")
      .map((f) => f.attrs.var);
    expect(campos).toEqual(["FORM_TYPE"]);
    expect(
      consultas[1]?.getChild("query", NS.MAM)?.getChild("set", NS.RSM)?.getChildText("before"),
    ).toBe("p1");
  });
});

describe("loadLastMessages", () => {
  test("uma consulta de 1 mensagem por contato, com o filtro do contato", async () => {
    const consultas: Element[] = [];
    const { connection } = makeConnection(async (el) => {
      if (childNs(el) !== NS.MAM) return undefined;
      consultas.push(el);
      return parse(`<iq type="result"><fin xmlns="${NS.MAM}" complete="true"/></iq>`);
    });
    const { session } = makeSession({ connection });
    await session.loadLastMessages(["ana@q", "bia@q", "caio@q"]);

    const resumo = consultas.map((c) => {
      const query = c.getChild("query", NS.MAM);
      const withField = query
        ?.getChild("x", "jabber:x:data")
        ?.getChildren("field")
        .find((f) => f.attrs.var === "with");
      return [
        withField?.getChildText("value"),
        query?.getChild("set", NS.RSM)?.getChildText("max"),
      ];
    });
    expect(resumo).toEqual([
      ["ana@q", "1"],
      ["bia@q", "1"],
      ["caio@q", "1"],
    ]);
  });
});

describe("loadOlder", () => {
  const pagina = (n: number, ids: string[], complete = false) =>
    `<iq type="result"><fin xmlns="${NS.MAM}" complete="${complete}"><set xmlns="${NS.RSM}"><first>p${n}</first></set></fin></iq>|` +
    ids.join(",");

  test("pula páginas que só repetem o que já está na tela (Dino reenviando a mesma mensagem em loop)", async () => {
    const roteiro = [pagina(1, ["dup"]), pagina(2, ["dup"]), pagina(3, ["nova", "dup"])];
    let chamada = 0;
    const { connection } = makeConnection(async (el, conn) => {
      if (childNs(el) !== NS.MAM) return undefined;
      const [fin, ids] = roteiro[chamada++]!.split("|");
      const queryId = el.getChild("query", NS.MAM)?.attrs.queryid;
      for (const id of ids!.split(",")) {
        await session.handleStanza(
          parse(
            `<message from="${conn.me}"><result xmlns="${NS.MAM}" queryid="${queryId}" id="srv-${id}-${chamada}"><forwarded xmlns="${NS.FORWARD}">` +
              `<message xmlns="jabber:client" from="ana@q/d" to="${EU}" type="chat" id="${id}"><body>x</body></message></forwarded></result></message>`,
          ),
        );
      }
      return parse(fin!);
    });
    const { session } = makeSession({ connection });
    const resultado = await session.loadOlder({
      conversationId: "ana@q",
      kind: "direct",
      before: "p0",
      isKnown: (m) => m.id === "dup",
    });
    expect(chamada).toBe(3);
    expect(resultado.messages.map((m) => m.id)).toContain("nova");
    expect(resultado.first).toBe("p3");
  });

  test("para no limite de páginas e devolve o cursor para continuar depois", async () => {
    let chamada = 0;
    const { connection } = makeConnection(async (el) => {
      if (childNs(el) !== NS.MAM) return undefined;
      chamada += 1;
      return parse(
        `<iq type="result"><fin xmlns="${NS.MAM}" complete="false"><set xmlns="${NS.RSM}"><first>p${chamada}</first></set></fin></iq>`,
      );
    });
    const { session } = makeSession({ connection });
    const resultado = await session.loadOlder({
      conversationId: "ana@q",
      kind: "direct",
      isKnown: () => true,
      maxPages: 3,
    });
    expect(chamada).toBe(3);
    expect(resultado).toMatchObject({ complete: false, first: "p3" });
  });
});

describe("loadOlder pula rajada por tempo", () => {
  test("depois de duas páginas só de repetidas, pede o que foi arquivado antes do segundo da rajada", async () => {
    const consultas: Element[] = [];
    let chamada = 0;
    const { connection } = makeConnection(async (el, conn) => {
      if (childNs(el) !== NS.MAM) return undefined;
      consultas.push(el);
      chamada += 1;
      const queryId = el.getChild("query", NS.MAM)?.attrs.queryid;
      const id = chamada === 3 ? "antiga" : "dup";
      await session.handleStanza(
        parse(
          `<message from="${conn.me}"><result xmlns="${NS.MAM}" queryid="${queryId}" id="s${chamada}"><forwarded xmlns="${NS.FORWARD}">` +
            `<delay xmlns="${NS.DELAY}" stamp="2026-12-11T15:36:45.500Z"/>` +
            `<message xmlns="jabber:client" from="ana@q/d" to="${EU}" type="chat" id="${id}"><body>x</body></message></forwarded></result></message>`,
        ),
      );
      return parse(
        `<iq type="result"><fin xmlns="${NS.MAM}" complete="false"><set xmlns="${NS.RSM}"><first>p${chamada}</first></set></fin></iq>`,
      );
    });
    const { session } = makeSession({ connection });
    const resultado = await session.loadOlder({
      conversationId: "ana@q",
      kind: "direct",
      before: "p0",
      isKnown: (m) => m.id === "dup",
    });

    const terceira = consultas[2]
      ?.getChild("query", NS.MAM)
      ?.getChild("x", "jabber:x:data")
      ?.getChildren("field")
      .find((f) => f.attrs.var === "end");
    expect(terceira?.getChildText("value")).toBe("2026-12-11T15:36:44.500Z");
    expect(resultado.messages.map((m) => m.id)).toContain("antiga");
  });
});

describe("ping", () => {
  test("ping XEP-0199 para o domínio: o Openfire derruba conexão sem tráfego em 300 s", async () => {
    const { session, requests } = makeSession({});
    await session.ping();
    const ping = requests.at(-1);
    expect(ping?.attrs).toMatchObject({ type: "get", to: "example.com" });
    expect(ping?.getChild("ping", "urn:xmpp:ping")).toBeDefined();
  });
});
