/**
 * SCRAM-SHA-1 (RFC 5802) com WebCrypto, no formato de mecanismo do `saslmechanisms` que o
 * xmpp.js usa. Existe porque o build de navegador do xmpp.js DESLIGA o SCRAM dele (depende do
 * `crypto` do Node): no webview sobraria só o PLAIN, que sem TLS entrega a senha legível.
 *
 * `name` e `clientFirst` são getters de propósito: o `saslmechanisms` lê `Mech.prototype.name`.
 */
import { fromBase64, toBase64 } from "@core/encoding/base64";

export class ScramVerificationError extends Error {
  constructor() {
    super("O servidor não confirmou a identidade.");
    this.name = new.target.name;
  }
}

interface Credentials {
  username: string;
  password: string;
}

const GS2_HEADER = "n,,";
const encoder = new TextEncoder();

const randomNonce = () => toBase64(crypto.getRandomValues(new Uint8Array(18)));

/** RFC 5802: `,` e `=` no usuário viram `=2C` e `=3D`. */
const escapeUsername = (username: string) => username.replaceAll("=", "=3D").replaceAll(",", "=2C");

const parseAttributes = (message: string) =>
  Object.fromEntries(message.split(",").map((part) => [part.slice(0, 1), part.slice(2)] as const));

const hmac = async (key: Uint8Array<ArrayBuffer>, data: string | Uint8Array<ArrayBuffer>) => {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, bytes));
};

const sha1 = async (data: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest("SHA-1", data));

const pbkdf2 = async (password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) => {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-1", salt, iterations }, key, 160),
  );
};

const xor = (a: Uint8Array, b: Uint8Array) => a.map((byte, i) => byte ^ (b[i] ?? 0));

interface ServerFirst {
  message: string;
  nonce: string;
  salt: Uint8Array<ArrayBuffer>;
  iterations: number;
}

export class ScramSha1Mechanism {
  get name() {
    return "SCRAM-SHA-1";
  }

  get clientFirst() {
    return true;
  }

  isServerVerified = false;

  private readonly makeNonce: () => string;
  private clientNonce = "";
  private clientFirstBare = "";
  private serverFirst: ServerFirst | undefined;
  private expectedServerSignature = "";

  constructor(options: { nonce?: () => string } = {}) {
    this.makeNonce = options.nonce ?? randomNonce;
  }

  async response(credentials: Credentials): Promise<string> {
    if (this.serverFirst) return this.buildClientFinal(credentials.password, this.serverFirst);
    this.clientNonce = this.makeNonce();
    this.clientFirstBare = `n=${escapeUsername(credentials.username)},r=${this.clientNonce}`;
    return GS2_HEADER + this.clientFirstBare;
  }

  async challenge(message: string): Promise<void> {
    const attributes = parseAttributes(message);
    if (attributes.v !== undefined) return this.verifyServer(attributes.v);
    this.serverFirst = this.parseServerFirst(message, attributes);
  }

  private parseServerFirst(message: string, attributes: Record<string, string>): ServerFirst {
    const nonce = attributes.r ?? "";
    const salt = fromBase64(attributes.s ?? "");
    const iterations = Number(attributes.i);
    // O nonce do servidor TEM que continuar o meu: senão é replay ou servidor falso.
    if (
      !nonce.startsWith(this.clientNonce) ||
      !salt ||
      !Number.isInteger(iterations) ||
      iterations < 1
    )
      throw new ScramVerificationError();
    return { message, nonce, salt, iterations };
  }

  private async buildClientFinal(password: string, serverFirst: ServerFirst) {
    const salted = await pbkdf2(password, serverFirst.salt, serverFirst.iterations);
    const clientKey = await hmac(salted, "Client Key");
    const finalWithoutProof = `c=${btoa(GS2_HEADER)},r=${serverFirst.nonce}`;
    const authMessage = `${this.clientFirstBare},${serverFirst.message},${finalWithoutProof}`;
    const clientSignature = await hmac(await sha1(clientKey), authMessage);
    this.expectedServerSignature = toBase64(
      await hmac(await hmac(salted, "Server Key"), authMessage),
    );
    return `${finalWithoutProof},p=${toBase64(xor(clientKey, clientSignature))}`;
  }

  private verifyServer(signature: string) {
    if (!this.expectedServerSignature || signature !== this.expectedServerSignature)
      throw new ScramVerificationError();
    this.isServerVerified = true;
  }
}
