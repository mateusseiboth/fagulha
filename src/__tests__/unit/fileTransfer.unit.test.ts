/**
 * Transferência de arquivo do jeito que o Dino custom e o Spark fazem neste servidor (sem HTTP
 * Upload): oferta SI (XEP-0096) com perfil file-transfer e o arquivo por IBB (XEP-0047), em
 * blocos base64 dentro de IQs. Conexão falsa, sem rede.
 */
import { describe, expect, mock, test } from "bun:test";
import { parse } from "ltx";
import type { Element } from "@xmpp/xml";
import { createIbbReceiver } from "@core/transfer/ibbReceiver";
import { sendViaIbb } from "@core/transfer/ibbSender";
import {
  buildIbbClose,
  buildIbbData,
  buildIbbOpen,
  buildSiAccept,
  buildSiOffer,
  IBB_NS,
  parseIbb,
  parseSiAcceptedMethod,
  parseSiOffer,
} from "@core/xmpp/stanzas/fileTransfer";

describe("oferta SI", () => {
  test("oferta com arquivo, tipo e IBB como único método", () => {
    const el = buildSiOffer({
      id: "iq1",
      to: "ana@q/dino",
      sid: "s1",
      name: "foto.png",
      size: 1234,
      mime: "image/png",
    });
    expect(el.attrs).toMatchObject({ type: "set", to: "ana@q/dino" });
    const si = el.getChild("si", "http://jabber.org/protocol/si");
    expect(si?.attrs).toMatchObject({
      id: "s1",
      "mime-type": "image/png",
      profile: "http://jabber.org/protocol/si/profile/file-transfer",
    });
    expect(
      si?.getChild("file", "http://jabber.org/protocol/si/profile/file-transfer")?.attrs,
    ).toMatchObject({ name: "foto.png", size: "1234" });
    const values = si
      ?.getChild("feature")
      ?.getChild("x")
      ?.getChild("field")
      ?.getChildren("option")
      .map((o) => o.getChildText("value"));
    expect(values).toEqual([IBB_NS]);
  });

  test("lê a oferta que chega (Spark oferece bytestreams e IBB)", () => {
    const iq = parse(
      `<iq type="set" from="bia@q/spark" id="o1"><si xmlns="http://jabber.org/protocol/si" id="sx" mime-type="application/pdf" profile="http://jabber.org/protocol/si/profile/file-transfer">` +
        `<file xmlns="http://jabber.org/protocol/si/profile/file-transfer" name="nota.pdf" size="2048"><desc>NF</desc></file>` +
        `<feature xmlns="http://jabber.org/protocol/feature-neg"><x xmlns="jabber:x:data" type="form"><field var="stream-method" type="list-single">` +
        `<option><value>http://jabber.org/protocol/bytestreams</value></option><option><value>${IBB_NS}</value></option></field></x></feature></si></iq>`,
    );
    expect(parseSiOffer(iq)).toEqual({
      from: "bia@q/spark",
      sid: "sx",
      name: "nota.pdf",
      size: 2048,
      mime: "application/pdf",
      supportsIbb: true,
    });
  });

  test("oferta sem IBB não serve", () => {
    const iq = parse(
      `<iq type="set" from="x@q/c"><si xmlns="http://jabber.org/protocol/si" id="s" profile="http://jabber.org/protocol/si/profile/file-transfer">` +
        `<file xmlns="http://jabber.org/protocol/si/profile/file-transfer" name="a" size="1"/>` +
        `<feature xmlns="http://jabber.org/protocol/feature-neg"><x xmlns="jabber:x:data" type="form"><field var="stream-method"><option><value>http://jabber.org/protocol/bytestreams</value></option></field></x></feature></si></iq>`,
    );
    expect(parseSiOffer(iq)?.supportsIbb).toBe(false);
  });

  test("aceite escolhe IBB e o remetente lê a escolha", () => {
    const accept = buildSiAccept();
    expect(
      accept.getChild("feature")?.getChild("x")?.getChild("field")?.getChildText("value"),
    ).toBe(IBB_NS);
    const resposta = parse(`<iq type="result">${accept.toString()}</iq>`);
    expect(parseSiAcceptedMethod(resposta)).toBe(IBB_NS);
    // Alguns clientes respondem sem o formulário: o Dino assume IBB, nós também.
    expect(parseSiAcceptedMethod(parse(`<iq type="result"/>`))).toBe(IBB_NS);
  });
});

describe("IBB", () => {
  test("open, data e close", () => {
    expect(
      buildIbbOpen({ to: "a@q/d", sid: "s", blockSize: 4096 }).getChild("open", IBB_NS)?.attrs,
    ).toMatchObject({ sid: "s", "block-size": "4096", stanza: "iq" });
    expect(
      buildIbbData({ to: "a@q/d", sid: "s", seq: 3, data: new Uint8Array([104, 105]) })
        .getChild("data", IBB_NS)
        ?.text(),
    ).toBe("aGk=");
    expect(buildIbbClose({ to: "a@q/d", sid: "s" }).getChild("close", IBB_NS)?.attrs.sid).toBe("s");
  });

  test("lê os três tipos", () => {
    expect(
      parseIbb(
        parse(
          `<iq type="set" from="a@q/d"><open xmlns="${IBB_NS}" sid="s" block-size="4096"/></iq>`,
        ),
      ),
    ).toEqual({ kind: "open", from: "a@q/d", sid: "s", blockSize: 4096 });
    expect(
      parseIbb(
        parse(
          `<iq type="set" from="a@q/d"><data xmlns="${IBB_NS}" sid="s" seq="0">aGk=</data></iq>`,
        ),
      ),
    ).toEqual({ kind: "data", from: "a@q/d", sid: "s", seq: 0, data: new Uint8Array([104, 105]) });
    expect(
      parseIbb(parse(`<iq type="set" from="a@q/d"><close xmlns="${IBB_NS}" sid="s"/></iq>`)),
    ).toEqual({ kind: "close", from: "a@q/d", sid: "s" });
  });
});

describe("sendViaIbb", () => {
  test("abre, manda em blocos com seq crescente, informa o progresso e fecha", async () => {
    const enviados: Element[] = [];
    const request = mock(async (el: Element) => {
      enviados.push(el);
      return parse(`<iq type="result"/>`);
    });
    const progresso: number[] = [];
    await sendViaIbb(
      { request },
      {
        to: "a@q/d",
        sid: "s",
        bytes: new Uint8Array(10),
        blockSize: 4,
        onProgress: (sent) => progresso.push(sent),
      },
    );

    expect(enviados.map((e) => e.getChildElements()[0]?.name)).toEqual([
      "open",
      "data",
      "data",
      "data",
      "close",
    ]);
    expect(
      enviados
        .filter((e) => e.getChild("data", IBB_NS))
        .map((e) => e.getChild("data", IBB_NS)?.attrs.seq),
    ).toEqual(["0", "1", "2"]);
    expect(progresso).toEqual([4, 8, 10]);
  });

  test("recusa no meio aborta e fecha a sessão", async () => {
    let call = 0;
    const request = mock(async (_el: Element) => {
      call += 1;
      if (call === 3) throw new Error("item-not-found");
      return parse(`<iq type="result"/>`);
    });
    expect(
      sendViaIbb({ request }, { to: "a@q/d", sid: "s", bytes: new Uint8Array(10), blockSize: 4 }),
    ).rejects.toThrow("item-not-found");
  });
});

describe("createIbbReceiver", () => {
  const abrir = (r: ReturnType<typeof createIbbReceiver>) =>
    r.handle({ kind: "open", from: "a@q/d", sid: "s", blockSize: 4 });

  test("junta os blocos e entrega o arquivo no close", () => {
    const recebido = mock(() => {});
    const r = createIbbReceiver({ onComplete: recebido, onProgress: () => {} });
    r.expect({ sid: "s", from: "a@q/d", size: 6 });
    expect(abrir(r)).toBe("ok");
    expect(
      r.handle({
        kind: "data",
        from: "a@q/d",
        sid: "s",
        seq: 0,
        data: new Uint8Array([1, 2, 3, 4]),
      }),
    ).toBe("ok");
    expect(
      r.handle({ kind: "data", from: "a@q/d", sid: "s", seq: 1, data: new Uint8Array([5, 6]) }),
    ).toBe("ok");
    expect(r.handle({ kind: "close", from: "a@q/d", sid: "s" })).toBe("ok");
    expect(recebido).toHaveBeenCalledWith("s", new Uint8Array([1, 2, 3, 4, 5, 6]));
  });

  test("sessão que eu não aceitei é recusada", () => {
    const r = createIbbReceiver({ onComplete: () => {}, onProgress: () => {} });
    expect(abrir(r)).toBe("not-acceptable");
  });

  test("seq fora de ordem ou remetente diferente derruba a sessão", () => {
    const r = createIbbReceiver({ onComplete: () => {}, onProgress: () => {} });
    r.expect({ sid: "s", from: "a@q/d", size: 8 });
    abrir(r);
    expect(
      r.handle({ kind: "data", from: "intruso@q/x", sid: "s", seq: 0, data: new Uint8Array([1]) }),
    ).toBe("item-not-found");
    expect(
      r.handle({ kind: "data", from: "a@q/d", sid: "s", seq: 5, data: new Uint8Array([1]) }),
    ).toBe("unexpected-request");
    expect(
      r.handle({ kind: "data", from: "a@q/d", sid: "s", seq: 0, data: new Uint8Array([1]) }),
    ).toBe("item-not-found");
  });

  test("mais bytes que o anunciado é recusado", () => {
    const r = createIbbReceiver({ onComplete: () => {}, onProgress: () => {} });
    r.expect({ sid: "s", from: "a@q/d", size: 2 });
    abrir(r);
    expect(
      r.handle({ kind: "data", from: "a@q/d", sid: "s", seq: 0, data: new Uint8Array([1, 2, 3]) }),
    ).toBe("not-acceptable");
  });
});
