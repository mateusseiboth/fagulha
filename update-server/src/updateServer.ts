/**
 * Servidor de atualização do Fagulha. GET serve os arquivos da pasta para a rede interna (o
 * updater confere a assinatura de cada instalador, então o HTTP sem TLS não abre brecha). PUT
 * recebe o que o GitHub Actions gerou, só com `Authorization: Bearer <chave>`.
 */
import { timingSafeEqual } from "node:crypto";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { isSafeFileName } from "@update-server/fileName";

export interface UpdateServerOptions {
  dataDir: string;
  /** Vazia: o servidor só serve, não aceita upload. */
  uploadKey: string;
}

type Handler = (name: string, request: Request) => Promise<Response>;

/** O app consulta o manifesto a cada 5 minutos: tem que ver a versão nova assim que sair. */
const CACHE_BY_NAME: Record<string, string> = { "latest.json": "no-cache" };
const IMMUTABLE = "public, max-age=31536000, immutable";

const isAuthorized = (request: Request, uploadKey: string) => {
  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${uploadKey}`);
  return !!uploadKey && sent.length === expected.length && timingSafeEqual(sent, expected);
};

/** O Cloudflare carimba todo pedido que passa pelo túnel; quem está na rede interna não manda. */
const isFromPublicRoute = (request: Request) => request.headers.has("cf-connecting-ip");

const nameOf = (url: URL) => {
  const name = decodeURIComponent(url.pathname.slice(1));
  return isSafeFileName(name) ? name : undefined;
};

export const createUpdateServer = ({ dataDir, uploadKey }: UpdateServerOptions) => {
  // A rota do Cloudflare existe só para o GitHub Actions enviar. O binário carrega a chave fixa
  // do Dino e o endereço do servidor: download só pela rede interna.
  const serve: Handler = async (name, request) => {
    if (isFromPublicRoute(request)) return new Response("Não encontrado.", { status: 404 });
    const file = Bun.file(join(dataDir, name));
    if (!(await file.exists())) return new Response("Não encontrado.", { status: 404 });
    return new Response(file, { headers: { "cache-control": CACHE_BY_NAME[name] ?? IMMUTABLE } });
  };

  /** Grava num temporário e troca de uma vez: quem baixa no meio nunca pega arquivo pela metade. */
  const save: Handler = async (name, request) => {
    if (!isAuthorized(request, uploadKey)) return new Response("Não autorizado.", { status: 401 });
    const target = join(dataDir, name);
    const partial = join(dataDir, `.${name}.${crypto.randomUUID()}.part`);
    await Bun.write(partial, request);
    await rename(partial, target);
    return new Response("Gravado.", { status: 201 });
  };

  const HANDLERS: Record<string, Handler> = { GET: serve, HEAD: serve, PUT: save };

  const fetch = async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response("ok");
    const handler = HANDLERS[request.method];
    if (!handler) return new Response("Método não permitido.", { status: 405 });
    const name = nameOf(url);
    if (!name) return new Response("Nome de arquivo inválido.", { status: 400 });
    return handler(name, request);
  };

  return { fetch };
};
