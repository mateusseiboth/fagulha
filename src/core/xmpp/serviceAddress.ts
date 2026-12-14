/**
 * Endereço do WebSocket do XMPP. Na rede da empresa é `ws://192.0.2.20:7070/ws/` (o Openfire não
 * tem TLS estável); por fora é o `wss://` do túnel da Cloudflare, que termina o TLS e repassa
 * para a 7070. Só o nome do host vai por `wss`, que é o caso do túnel.
 */
const WEBSOCKET_PROTOCOLS: Record<string, string> = {
  "ws:": "ws:",
  "wss:": "wss:",
  "http:": "ws:",
  "https:": "wss:",
};

const OPENFIRE_PATH = "/ws/";

const hasProtocol = (text: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(text);

const parseUrl = (text: string) => {
  try {
    return new URL(hasProtocol(text) ? text : `wss://${text}`);
  } catch {
    return undefined;
  }
};

export const normalizeServiceAddress = (input: string) => {
  const url = parseUrl(input.trim());
  const protocol = url ? WEBSOCKET_PROTOCOLS[url.protocol] : undefined;
  if (!url?.hostname || !protocol) return undefined;
  const path = url.pathname === "/" ? OPENFIRE_PATH : url.pathname;
  return `${protocol}//${url.host}${path}${url.search}`;
};
