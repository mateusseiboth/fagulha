/**
 * WhatsApp e Telegram: sobe o sidecar, liga os eventos à store e expõe as ações da tela.
 * Nada aqui toca o XMPP: são mundos separados, só dividem a janela.
 */
import { SidecarError } from "@core/sidecar/sidecarClient";
import type {
  ExternalProvider,
  ProviderStatus,
  SidecarChat,
  SidecarMessage,
} from "@core/sidecar/sidecarTypes";
import { platform } from "@lib/platform";
import { useProviderStore } from "@stores/useProviderStore";
import { useUiStore } from "@stores/useUiStore";
import { getSidecar, startSidecar, type TelegramApi } from "@features/providers/sidecarProcess";

export const PROVIDERS: readonly ExternalProvider[] = ["whatsapp", "telegram"];
const TELEGRAM_API_ACCOUNT = "fagulha-telegram-api";
const RESTART_DELAY_MS = 3000;
const MAX_RESTARTS = 5;
const PROVIDER_LABEL: Record<ExternalProvider, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
};

const store = () => useProviderStore.getState();

const requireSidecar = () => {
  const sidecar = getSidecar();
  if (!sidecar)
    throw new SidecarError(
      "internal",
      "O serviço de WhatsApp e Telegram não está rodando. Abra o app de novo.",
    );
  return sidecar;
};

const call = <T>(provider: ExternalProvider, action: string, params?: Record<string, unknown>) =>
  requireSidecar().request<T>(`${provider}.${action}`, params);

// ── Eventos ──────────────────────────────────────────────────────────────────────

const isVisible = async (provider: ExternalProvider, chatId: string) =>
  useUiStore.getState().provider === provider &&
  store().activeChat[provider] === chatId &&
  (await platform.isFocused());

const notifyMessage = async (provider: ExternalProvider, message: SidecarMessage) => {
  if (message.fromMe || (await isVisible(provider, message.chatId))) return;
  const chat = store().data[provider].chats[message.chatId];
  const title =
    chat?.kind === "direct" || !chat
      ? message.senderName
      : `${message.senderName} em ${chat.title}`;
  void platform.notify(`${title} · ${PROVIDER_LABEL[provider]}`, message.text ?? "Mídia");
};

const EVENT_HANDLERS: Record<string, (provider: ExternalProvider, data: unknown) => void> = {
  status: (provider, data) => {
    const status = data as ProviderStatus;
    store().setStatus(provider, status);
    if (status.state !== "connected") return;
    store().setWanted(provider, true);
    void refreshChats(provider);
  },
  message: (provider, data) => {
    store().addMessages(provider, [data as SidecarMessage]);
    void notifyMessage(provider, data as SidecarMessage);
  },
  chat: (provider, data) => store().setChats(provider, [data as SidecarChat]),
  qr: (provider, data) => store().setQr(provider, (data as { code: string }).code),
};

const onEvent = (event: string, data: unknown) => {
  const [provider, kind] = event.split(".") as [ExternalProvider, string];
  if (!PROVIDERS.includes(provider)) return;
  EVENT_HANDLERS[kind ?? ""]?.(provider, data);
};

// ── Ciclo de vida ────────────────────────────────────────────────────────────────

export const loadTelegramApi = async (): Promise<TelegramApi | undefined> => {
  const raw = await platform.loadPassword(TELEGRAM_API_ACCOUNT).catch(() => undefined);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as TelegramApi;
  } catch {
    return undefined;
  }
};

const refreshChats = async (provider: ExternalProvider) =>
  store().setChats(provider, await call<SidecarChat[]>(provider, "chats.list"));

const bootProvider = async (provider: ExternalProvider) => {
  store().setStatus(provider, await call<ProviderStatus>(provider, "status"));
  await refreshChats(provider).catch(() => undefined);
  if (store().wanted[provider]) await connectProvider(provider).catch(() => undefined);
};

let restarts = 0;

const boot = async (): Promise<void> => {
  const sidecar = await startSidecar({
    ...(await loadTelegramApi().then((telegram) => (telegram ? { telegram } : {}))),
    onClose: () => {
      store().setAvailable(false);
      if (restarts >= MAX_RESTARTS) return;
      restarts += 1;
      window.setTimeout(
        () => void boot().catch((e: unknown) => console.error("[SIDECAR]", e)),
        RESTART_DELAY_MS,
      );
    },
  });
  if (!sidecar) return;
  sidecar.onEvent(onEvent);
  store().setAvailable(true);
  await Promise.all(
    PROVIDERS.map((p) => bootProvider(p).catch((e: unknown) => console.error("[SIDECAR]", p, e))),
  );
};

export const initProviders = () =>
  boot().catch((e: unknown) => console.error("[SIDECAR] não subiu", e));

// ── Ações da tela ────────────────────────────────────────────────────────────────

const withStatus = async (provider: ExternalProvider, run: () => Promise<ProviderStatus>) => {
  store().setError(provider, undefined);
  try {
    const status = await run();
    store().setStatus(provider, status);
    if (status.state === "connected") store().setWanted(provider, true);
    return status;
  } catch (error) {
    store().setError(provider, error instanceof SidecarError ? error.code : "internal");
    throw error;
  }
};

export const connectProvider = (provider: ExternalProvider) =>
  withStatus(provider, () => call<ProviderStatus>(provider, "connect"));

export const logoutProvider = async (provider: ExternalProvider) => {
  store().setWanted(provider, false);
  await withStatus(provider, () => call<ProviderStatus>(provider, "logout"));
  store().setChats(provider, []);
};

export const telegramLogin = {
  phone: (phone: string) =>
    withStatus("telegram", () => call<ProviderStatus>("telegram", "login.phone", { phone })),
  code: (code: string) =>
    withStatus("telegram", () => call<ProviderStatus>("telegram", "login.code", { code })),
  password: (password: string) =>
    withStatus("telegram", () => call<ProviderStatus>("telegram", "login.password", { password })),
};

/** Credenciais do Telegram vão no cofre do sistema e entram no sidecar por ambiente: reinicia o processo. */
export const saveTelegramApi = async (api: TelegramApi) => {
  await platform.savePassword(TELEGRAM_API_ACCOUNT, JSON.stringify(api));
  restarts = 0;
  await boot();
};

export const loadMessages = async (provider: ExternalProvider, chatId: string, before?: string) => {
  const messages = await call<SidecarMessage[]>(provider, "messages.list", {
    chatId,
    limit: 50,
    ...(before ? { before } : {}),
  });
  store().addMessages(provider, messages);
  return messages;
};

export const sendProviderMessage = async (
  provider: ExternalProvider,
  chatId: string,
  text: string,
  replyToId?: string,
) => {
  const message = await call<SidecarMessage>(provider, "messages.send", {
    chatId,
    text,
    ...(replyToId ? { replyToId } : {}),
  });
  store().addMessages(provider, [message]);
  return message;
};

export const markProviderRead = (provider: ExternalProvider, chatId: string, messageId: string) =>
  call(provider, "messages.markRead", { chatId, messageId }).catch(() => undefined);
