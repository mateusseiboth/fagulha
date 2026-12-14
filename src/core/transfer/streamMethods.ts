/**
 * Por onde o arquivo vai. Envio: SOCKS5 (direto, depois proxy do Openfire) e IBB por último.
 * Recebimento: só IBB quando a oferta traz IBB. O Smack (Spark) que recebe SOCKS5 + IBB no aceite
 * tenta o SOCKS5, não chega a mandar os streamhosts e não cai para o IBB (fagulha.log,
 * 2026-12-14); o Dino aceita só IBB pelo mesmo motivo. Outro Fagulha (SI depois do `unreachable`
 * do modo nativo) mantém o SOCKS5, que pelo proxy liga redes diferentes.
 */
import { BYTESTREAMS_NS, type Streamhost } from "@core/xmpp/stanzas/bytestreams";
import { IBB_NS } from "@core/xmpp/stanzas/fileTransfer";

export const SUPPORTED_METHODS: readonly string[] = [BYTESTREAMS_NS, IBB_NS];

export type TransferMethod = "native" | "direct" | "proxy" | "ibb";

export const chooseAcceptMethods = (
  offered: readonly string[],
  { fromFagulha }: { fromFagulha: boolean },
) => {
  const known = SUPPORTED_METHODS.filter((method) => offered.includes(method));
  if (fromFagulha || !known.includes(IBB_NS)) return known;
  return [IBB_NS];
};

/** Sem caminho no disco o Rust não tem o que ler: só o IBB, que lê pela página. */
export const planSendMethods = (accepted: readonly string[], { hasPath }: { hasPath: boolean }) =>
  SUPPORTED_METHODS.filter((m) => accepted.includes(m)).filter((m) => hasPath || m === IBB_NS);

/**
 * Cada IP morto custa segundos no Smack, que tenta um streamhost por vez. Três cobrem a rede da
 * empresa, uma VPN e uma segunda placa.
 */
const MAX_DIRECT_ADDRESSES = 3;

const isUsable = (ip: string) => !ip.startsWith("127.") && !ip.startsWith("169.254.");

const isPrivate = (ip: string) =>
  ip.startsWith("10.") || ip.startsWith("192.168.") || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

/** Rank: o IP que sai para o servidor, depois rede privada, depois o resto. */
const rankOf = (ip: string, preferred?: string) => {
  if (ip === preferred) return 0;
  return isPrivate(ip) ? 1 : 2;
};

export const orderDirectAddresses = ({
  addresses,
  preferred,
}: {
  addresses: readonly string[];
  preferred?: string;
}) =>
  [...new Set(addresses)]
    .filter(isUsable)
    .toSorted((a, b) => rankOf(a, preferred) - rankOf(b, preferred))
    .slice(0, MAX_DIRECT_ADDRESSES);

export const buildOwnStreamhosts = ({
  me,
  port,
  addresses,
  proxy,
}: {
  me: string;
  port: number;
  addresses: readonly string[];
  proxy?: Streamhost;
}): Streamhost[] => [
  ...addresses.map((host) => ({ jid: me, host, port })),
  ...(proxy ? [proxy] : []),
];

/** URLs do servidor HTTP do modo nativo, na mesma ordem dos streamhosts diretos. */
export const buildNativeUrls = ({
  port,
  addresses,
}: {
  port: number;
  addresses: readonly string[];
}) => addresses.map((ip) => `http://${ip}:${port}`);
