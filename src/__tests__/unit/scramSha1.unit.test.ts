/**
 * SCRAM-SHA-1 com WebCrypto. No webview o xmpp.js não traz SCRAM (o dele depende do `crypto` do
 * Node), e sem TLS o PLAIN expõe a senha. Vetor oficial da RFC 5802, seção 5.
 */
import { describe, expect, test } from "bun:test";
import { ScramSha1Mechanism } from "@core/xmpp/scramSha1";

const CREDENCIAIS = { username: "user", password: "pencil" };

describe("ScramSha1Mechanism", () => {
  test("troca completa da RFC 5802", async () => {
    const mech = new ScramSha1Mechanism({ nonce: () => "fyko+d2lbbFgONRv9qkxdawL" });
    expect(mech.name).toBe("SCRAM-SHA-1");
    expect(mech.clientFirst).toBe(true);

    expect(await mech.response(CREDENCIAIS)).toBe("n,,n=user,r=fyko+d2lbbFgONRv9qkxdawL");

    await mech.challenge("r=fyko+d2lbbFgONRv9qkxdawL3rfcNHYJY1ZVvWVs7j,s=QSXCR+Q6sek8bf92,i=4096");
    expect(await mech.response(CREDENCIAIS)).toBe(
      "c=biws,r=fyko+d2lbbFgONRv9qkxdawL3rfcNHYJY1ZVvWVs7j,p=v0X8v3Bz2T0CJGbJQyF0X+HI4Ts=",
    );

    await mech.challenge("v=rmF9pqV8S7suAoZWja4dJRkFsKQ=");
    expect(mech.isServerVerified).toBe(true);
  });

  test("assinatura do servidor errada é recusada (servidor falso)", async () => {
    const mech = new ScramSha1Mechanism({ nonce: () => "fyko+d2lbbFgONRv9qkxdawL" });
    await mech.response(CREDENCIAIS);
    await mech.challenge("r=fyko+d2lbbFgONRv9qkxdawL3rfcNHYJY1ZVvWVs7j,s=QSXCR+Q6sek8bf92,i=4096");
    await mech.response(CREDENCIAIS);
    expect(mech.challenge("v=AAAAAAAAAAAAAAAAAAAAAAAAAAA=")).rejects.toThrow(
      "O servidor não confirmou a identidade.",
    );
  });

  test("nonce do servidor que não começa com o meu é recusado", async () => {
    const mech = new ScramSha1Mechanism({ nonce: () => "abc" });
    await mech.response(CREDENCIAIS);
    expect(mech.challenge("r=outro,s=QSXCR+Q6sek8bf92,i=4096")).rejects.toThrow(
      "O servidor não confirmou a identidade.",
    );
  });

  test("usuário com vírgula e igual é escapado", async () => {
    const mech = new ScramSha1Mechanism({ nonce: () => "n" });
    expect(await mech.response({ username: "a,b=c", password: "x" })).toBe("n,,n=a=2Cb=3Dc,r=n");
  });
});
