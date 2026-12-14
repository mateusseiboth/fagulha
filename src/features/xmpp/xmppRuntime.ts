/**
 * Conexão XMPP viva do app (uma só). Cria o cliente, a sessão e liga os eventos do xmpp.js às
 * stores. A tela fala com isto pelos hooks de `@features/*`, nunca direto.
 */
import { describeLoginError } from "@core/chat/preview";
import { resolvePresence } from "@core/presence/presencePolicy";
import { orderResourcesForFiles } from "@core/transfer/transferPolicy";
import { computeCapsVer, FAGULHA_DISCO } from "@core/xmpp/caps";
import { createXmppClient, type XmppAccount } from "@core/xmpp/xmppClient";
import { createXmppSession, type XmppSession } from "@core/xmpp/xmppSession";
import { useAccountStore, type ConnectionStatus } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { useAvatarStore } from "@stores/useAvatarStore";
import { usePresenceStore } from "@stores/usePresenceStore";
import { createStoreSink } from "@features/xmpp/storeSink";
import { platform } from "@lib/platform";
import { transferBridge } from "@lib/transferNative";

/** Bem abaixo dos 300 s em que o Openfire corta conexão sem tráfego. */
const KEEPALIVE_MS = 60_000;
let keepalive: number | undefined;

const startKeepalive = (session: XmppSession) => {
  window.clearInterval(keepalive);
  keepalive = window.setInterval(() => void session.ping().catch(() => undefined), KEEPALIVE_MS);
};

type XmppClientHandle = ReturnType<typeof createXmppClient>;

type Runtime = Pick<XmppClientHandle, "entity" | "isPassword" | "setPassword"> & {
  session: XmppSession;
};

let runtime: Runtime | undefined;

const XMPP_STATUS: Record<string, ConnectionStatus> = {
  connecting: "connecting",
  connect: "connecting",
  opening: "connecting",
  open: "connecting",
  online: "online",
  disconnect: "reconnecting",
  offline: "offline",
};

export const getSession = () => runtime?.session;

/** Páginas recentes do arquivo inteiro: pega quem conversou comigo e não está no roster. */
const RECENT_PAGES = 2;

/** Monta a lista lateral como o Dino: última mensagem de cada contato + o que foi recente. */
const syncRecentConversations = async (session: XmppSession) => {
  const contacts = useChatStore.getState().roster.map((c) => c.jid);
  const [recent, last] = await Promise.all([
    session.loadRecentMessages({ pages: RECENT_PAGES }),
    session.loadLastMessages(contacts),
  ]);
  useChatStore.getState().addMessages([...last, ...recent], { fromHistory: true });
};

const withTransfers = (service: string) => {
  const native = transferBridge.createNative(() => hostOf(service));
  return {
    ...(native ? { transferNative: native } : {}),
    incomingFiles: transferBridge.createFileStore(),
  };
};

const currentPresence = () => {
  const presence = resolvePresence({
    manual: usePresenceStore.getState().manual,
    idleSeconds: 0,
    now: Date.now(),
  });
  usePresenceStore.getState().setPublished(presence);
  return presence;
};

/** Host do servidor XMPP: o Rust acha por ele o IP desta máquina que a rede da empresa alcança. */
const hostOf = (service: string) => {
  try {
    return new URL(service).hostname;
  } catch {
    return undefined;
  }
};

export const connectXmpp = async (account: XmppAccount & { nick: string }) => {
  await disconnectXmpp();
  const accountStore = useAccountStore.getState();
  accountStore.setStatus("connecting");

  const { entity, connection, isPassword, setPassword } = createXmppClient(account);
  const session = createXmppSession({
    connection,
    sink: createStoreSink(),
    nick: account.nick,
    capsVer: await computeCapsVer(FAGULHA_DISCO),
    clientsOf: (jid) => useChatStore.getState().clientsOf(jid),
    lockOf: (id) => useChatStore.getState().lockOf(id),
    ...(useAvatarStore.getState().myHash ? { photoHash: useAvatarStore.getState().myHash } : {}),
    resourcesOf: (jid) => orderResourcesForFiles(jid, useChatStore.getState().presences[jid] ?? {}),
    ...withTransfers(account.service),
  });
  runtime = { entity, session, isPassword, setPassword };

  entity.on(
    "stanza",
    (el) => void session.handleStanza(el).catch((e: unknown) => console.error("[XMPP] stanza", e)),
  );
  entity.on("status", (status) => {
    const mapped = XMPP_STATUS[status];
    if (mapped && useAccountStore.getState().status !== "error")
      useAccountStore.getState().setStatus(mapped);
  });
  entity.on("online", () => {
    startKeepalive(session);
    useAccountStore.getState().setMe(connection.me);
    void session
      .start(currentPresence())
      .then(() => {
        // Download do modo nativo que o app fechou no meio continua de onde parou.
        void session.resumeDownloads().catch(() => undefined);
        return syncRecentConversations(session);
      })
      .catch((e: unknown) => console.error("[XMPP] início da sessão", e));
  });
  entity.on("error", (error) => console.error("[XMPP]", error));

  try {
    await entity.start();
  } catch (error) {
    runtime = undefined;
    await entity.stop().catch(() => undefined);
    const message = describeLoginError(error as { condition?: string; name?: string });
    useAccountStore.getState().setStatus("error", message);
    throw new Error(message, { cause: error });
  }
};

export class WrongPasswordError extends Error {
  constructor() {
    super("A senha atual não confere.");
    this.name = new.target.name;
  }
}

const PASSWORD_ERRORS: Record<string, string> = {
  "not-authorized": "O servidor não deixou trocar a senha. Fale com o suporte.",
  forbidden: "O servidor não deixou trocar a senha. Fale com o suporte.",
  "not-allowed": "O servidor não deixou trocar a senha. Fale com o suporte.",
  "not-acceptable": "O servidor recusou a nova senha. Tente outra.",
  "bad-request": "O servidor recusou a nova senha. Tente outra.",
};

/** Troca a senha da conta conectada. A reconexão passa a usar a nova. */
export const changeXmppPassword = async ({ current, next }: { current: string; next: string }) => {
  if (!runtime) throw new Error("Sem conexão. Tente de novo em instantes.");
  if (!runtime.isPassword(current)) throw new WrongPasswordError();
  await runtime.session.changePassword(next).catch((error: { condition?: string }) => {
    throw new Error(
      PASSWORD_ERRORS[error.condition ?? ""] ?? "Não foi possível trocar a senha. Tente de novo.",
      { cause: error },
    );
  });
  runtime.setPassword(next);
};

export const disconnectXmpp = async () => {
  const current = runtime;
  runtime = undefined;
  window.clearInterval(keepalive);
  if (!current) return;
  current.entity.removeAllListeners();
  await current.entity.stop().catch(() => undefined);
  // Não limpa a store: fechar o app também passa aqui, e a lista lateral precisa sobreviver.
  useAccountStore.getState().setStatus("offline");
};

// Sair do app fecha o stream de verdade: sem isso o Openfire guarda uma sessão fantasma.
platform.onQuitRequested(disconnectXmpp);
