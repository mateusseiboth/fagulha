/**
 * Envio por SOCKS5 Bytestreams (XEP-0065), depois do aceite SI:
 *
 * 1. o Rust escuta numa porta aleatória (conexão direta) e o proxy do Openfire entra por último;
 * 2. a lista de streamhosts vai para quem recebe, que conecta no primeiro que responder e diz qual
 *    usou (`streamhost-used`);
 * 3. direto: o Rust já tem o socket aceito. Proxy: o Rust conecta no proxy e a página pede a
 *    ativação (`activate`) antes de mandar.
 *
 * Erro antes do primeiro byte deixa o envio cair para o IBB; erro no meio (`StreamBrokenError`)
 * não, porque quem recebe já descartou a sessão.
 */
import type { Element } from "@xmpp/xml";
import { buildOwnStreamhosts, orderDirectAddresses } from "@core/transfer/streamMethods";
import type { FileSource, TransferNative } from "@core/transfer/transferNative";
import {
  buildActivate,
  buildStreamhostsQuery,
  computeDstAddr,
  parseStreamhostUsed,
  type Streamhost,
} from "@core/xmpp/stanzas/bytestreams";

/** Quem recebe tenta cada streamhost com alguns segundos de limite: 1 min cobre a lista toda. */
const STREAMHOSTS_TIMEOUT_MS = 60_000;

export class StreamBrokenError extends Error {
  constructor(cause: unknown) {
    super((cause as Error)?.message || "A transferência foi interrompida.", { cause });
    this.name = new.target.name;
  }
}

class NoStreamhostError extends Error {
  constructor() {
    super("Nenhum caminho direto disponível.");
    this.name = new.target.name;
  }
}

export interface BytestreamContext {
  request(element: Element, timeoutMs?: number): Promise<Element>;
  native: TransferNative;
  /** Meu JID completo: entra no DST.ADDR e é o JID dos streamhosts diretos. */
  me: string;
  proxy: () => Promise<Streamhost | undefined>;
}

type ViaProxy = { used?: string; proxy?: Streamhost; sid: string; hash: string; to: string };

/** Direto: o Rust já aceitou o socket. Proxy: conecta nele e pede para ligar as duas pontas. */
const PREPARE: Record<
  "direct" | "proxy",
  (ctx: BytestreamContext, via: ViaProxy) => Promise<void>
> = {
  direct: async () => {},
  proxy: async (ctx, { used, proxy, sid, hash, to }) => {
    if (!proxy || used !== proxy.jid) throw new NoStreamhostError();
    await ctx.native.connect({ id: sid, hosts: [proxy], hash });
    await ctx.request(buildActivate({ to: proxy.jid, sid, target: to }));
  },
};

const listenOrNothing = (ctx: BytestreamContext, req: { id: string; path: string; hash: string }) =>
  ctx.native.listen(req).catch(() => undefined);

export const sendViaBytestreams = async (
  ctx: BytestreamContext,
  {
    to,
    sid,
    source,
    onProgress,
    onMethod,
  }: {
    to: string;
    sid: string;
    source: FileSource & { path: string };
    onProgress?: (sent: number) => void;
    onMethod?: (method: "direct" | "proxy") => void;
  },
): Promise<"direct" | "proxy"> => {
  const hash = await computeDstAddr({ sid, initiator: ctx.me, target: to });
  const [endpoint, proxy] = await Promise.all([
    listenOrNothing(ctx, { id: sid, path: source.path, hash }),
    ctx.proxy(),
  ]);
  const streamhosts = buildOwnStreamhosts({
    me: ctx.me,
    port: endpoint?.port ?? 0,
    addresses: endpoint ? orderDirectAddresses(endpoint) : [],
    ...(proxy ? { proxy } : {}),
  });
  try {
    if (streamhosts.length === 0) throw new NoStreamhostError();
    const reply = await ctx.request(
      buildStreamhostsQuery({ to, sid, streamhosts }),
      STREAMHOSTS_TIMEOUT_MS,
    );
    const used = parseStreamhostUsed(reply);
    const method = used === ctx.me ? "direct" : "proxy";
    await PREPARE[method](ctx, {
      ...(used ? { used } : {}),
      ...(proxy ? { proxy } : {}),
      sid,
      hash,
      to,
    });
    onMethod?.(method);
    await ctx.native
      .send({ id: sid, onProgress: (bytes) => onProgress?.(bytes) })
      .catch((error) => {
        throw new StreamBrokenError(error);
      });
    return method;
  } catch (error) {
    await ctx.native.cancel(sid).catch(() => undefined);
    throw error;
  }
};
