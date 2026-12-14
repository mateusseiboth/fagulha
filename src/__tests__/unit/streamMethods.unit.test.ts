/**
 * Com que métodos o Fagulha aceita um arquivo SI. O Smack (Spark) que recebe SOCKS5 + IBB tenta o
 * SOCKS5, não manda os streamhosts e não cai para o IBB: com ele, só IBB (o Dino faz o mesmo).
 * Outro Fagulha (SI depois do `unreachable` do modo nativo) mantém o SOCKS5 pelo proxy. Puro.
 */
import { describe, expect, test } from "bun:test";
import { chooseAcceptMethods } from "@core/transfer/streamMethods";
import { BYTESTREAMS_NS } from "@core/xmpp/stanzas/bytestreams";
import { IBB_NS } from "@core/xmpp/stanzas/fileTransfer";

const AMBOS = [BYTESTREAMS_NS, IBB_NS];

describe("chooseAcceptMethods", () => {
  test("Spark oferece SOCKS5 e IBB: aceita só IBB", () => {
    expect(chooseAcceptMethods(AMBOS, { fromFagulha: false })).toEqual([IBB_NS]);
  });

  test("outro Fagulha oferece os dois: aceita os dois, SOCKS5 primeiro", () => {
    expect(chooseAcceptMethods([IBB_NS, BYTESTREAMS_NS], { fromFagulha: true })).toEqual(AMBOS);
  });

  test("sem IBB na oferta: fica o SOCKS5", () => {
    expect(chooseAcceptMethods([BYTESTREAMS_NS], { fromFagulha: false })).toEqual([BYTESTREAMS_NS]);
  });

  test("método desconhecido é ignorado", () => {
    expect(chooseAcceptMethods(["urn:outro"], { fromFagulha: false })).toEqual([]);
  });
});
