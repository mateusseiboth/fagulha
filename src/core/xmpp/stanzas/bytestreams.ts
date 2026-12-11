/**
 * SOCKS5 Bytestreams (XEP-0065), o método de transporte que o Spark (Smack) prefere dentro do SI.
 * A página só negocia por XMPP; todo TCP fica no Rust.
 */
import { xml, type Element } from "@xmpp/xml";

export const BYTESTREAMS_NS = "http://jabber.org/protocol/bytestreams";

/** Porta padrão do SOCKS5 quando o streamhost não diz qual. */
const DEFAULT_SOCKS_PORT = 1080;

export interface Streamhost {
  jid: string;
  host: string;
  port: number;
}

/**
 * DST.ADDR do pedido SOCKS5: SHA-1 de SID + JID completo de quem envia + JID completo de quem
 * recebe, em hex minúsculo. O proxy do Openfire e o Smack comparam exatamente isto.
 */
export const computeDstAddr = async ({
  sid,
  initiator,
  target,
}: {
  sid: string;
  initiator: string;
  target: string;
}) => {
  const digest = await crypto.subtle.digest(
    "SHA-1",
    new TextEncoder().encode(`${sid}${initiator}${target}`),
  );
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

const toStreamhost = (el: Element): Streamhost | undefined => {
  const { jid, host, port } = el.attrs;
  if (!jid || !host) return undefined;
  return { jid, host, port: Number(port ?? DEFAULT_SOCKS_PORT) };
};

export const buildStreamhostsQuery = ({
  id,
  to,
  sid,
  streamhosts,
}: {
  id?: string;
  to: string;
  sid: string;
  streamhosts: readonly Streamhost[];
}) =>
  xml(
    "iq",
    { type: "set", to, ...(id ? { id } : {}) },
    xml(
      "query",
      { xmlns: BYTESTREAMS_NS, sid, mode: "tcp" },
      ...streamhosts.map((s) => xml("streamhost", { jid: s.jid, host: s.host, port: s.port })),
    ),
  );

export const parseStreamhostsQuery = (iq: Element) => {
  const query = iq.getChild("query", BYTESTREAMS_NS);
  const streamhosts = (query?.getChildren("streamhost") ?? [])
    .map(toStreamhost)
    .filter((s): s is Streamhost => !!s);
  if (!query?.attrs.sid || streamhosts.length === 0) return undefined;
  return { from: iq.attrs.from ?? "", sid: query.attrs.sid as string, streamhosts };
};

/** Filho do IQ de resposta: qual streamhost quem recebe conseguiu usar. */
export const buildStreamhostUsed = ({ sid, jid }: { sid: string; jid: string }) =>
  xml("query", { xmlns: BYTESTREAMS_NS, sid }, xml("streamhost-used", { jid }));

export const parseStreamhostUsed = (iq: Element) =>
  iq.getChild("query", BYTESTREAMS_NS)?.getChild("streamhost-used")?.attrs.jid as
    | string
    | undefined;

export const buildProxyInfoQuery = (to: string) =>
  xml("iq", { type: "get", to }, xml("query", { xmlns: BYTESTREAMS_NS }));

export const parseProxyStreamhost = (iq: Element) => {
  const host = iq.getChild("query", BYTESTREAMS_NS)?.getChild("streamhost");
  return host ? toStreamhost(host) : undefined;
};

/** Quem envia pelo proxy, depois de conectar nele, pede para ligar as duas pontas. */
export const buildActivate = ({ to, sid, target }: { to: string; sid: string; target: string }) =>
  xml(
    "iq",
    { type: "set", to },
    xml("query", { xmlns: BYTESTREAMS_NS, sid }, xml("activate", {}, target)),
  );
