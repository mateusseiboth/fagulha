/**
 * WhatsApp e Telegram: sobe o sidecar, liga os eventos à store e expõe as ações da tela.
 * Nada aqui toca o XMPP: são mundos separados, só dividem a janela.
 */
import { canUseProvider } from "@core/access/privilegedUsers";
import { useAccountStore } from "@stores/useAccountStore";
import { shouldNotifyProviderMessage } from "@core/sidecar/providerNotify";
import { notifyMessage as showNotification } from "@features/notifications/notifyMessage";
import type { PresenceInfo, TypingInfo } from "@core/sidecar/providerPresence";
import { isMuted } from "@core/sidecar/providerReducer";
import { SidecarError } from "@core/sidecar/sidecarClient";
import type {
  ExternalProvider,
  ProviderStatus,
  SidecarChat,
  SidecarMessage,
  MediaKind,
  StickerItem,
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
  const chat = store().data[provider].chats[message.chatId];
  const notify = shouldNotifyProviderMessage({
    fromMe: message.fromMe,
    muted: !!chat && isMuted(chat),
    archived: !!chat?.archived,
    externalVisible: useUiStore.getState().externalVisible,
    onScreen: await isVisible(provider, message.chatId),
  });
  if (!notify) return;
  const title =
    chat?.kind === "direct" || !chat
      ? message.senderName
      : `${message.senderName} em ${chat.title}`;
  void showNotification({
    sender: `${title} · ${PROVIDER_LABEL[provider]}`,
    preview: message.text ?? "Mídia",
    target: { provider, id: message.chatId },
  });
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
    const message = data as SidecarMessage;
    store().addMessages(provider, [message]);
    // Mensagem chegou: o "digitando" daquela conversa acabou.
    if (!message.fromMe) store().setTyping(provider, message.chatId, undefined);
    void notifyMessage(provider, data as SidecarMessage);
  },
  chat: (provider, data) => store().setChats(provider, [data as SidecarChat]),
  qr: (provider, data) => store().setQr(provider, (data as { code: string }).code),
  // A lista de figurinhas da conta mudou: a tela pede de novo.
  stickers: (provider) => stickerListeners.forEach((listener) => listener(provider)),
  typing: (provider, data) => {
    const { chatId, senderName, state } = data as {
      chatId: string;
      senderName: string;
      state: TypingInfo["state"];
    };
    store().setTyping(provider, chatId, { state, senderName, at: Date.now() });
  },
  presence: (provider, data) => {
    const { chatId, ...presence } = data as { chatId: string } & PresenceInfo;
    store().setPresence(provider, chatId, presence);
  },
};

/** WhatsApp e Telegram só para os usuários restritos; quem não pode nem conecta nem recebe evento. */
const allowedProviders = () =>
  PROVIDERS.filter((p) => canUseProvider(p, useAccountStore.getState().me ?? ""));

const onEvent = (event: string, data: unknown) => {
  const [provider, kind] = event.split(".") as [ExternalProvider, string];
  if (!allowedProviders().includes(provider)) return;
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
  // Sidecar novo começa ausente: repete a presença antes de conectar.
  announcedAvailability = {};
  await announceAvailability();
  await Promise.all(
    allowedProviders().map((p) =>
      bootProvider(p).catch((e: unknown) => console.error("[SIDECAR]", p, e)),
    ),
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

const updateChat = (provider: ExternalProvider, chatId: string, patch: Partial<SidecarChat>) => {
  const chat = store().data[provider].chats[chatId];
  if (chat) store().setChats(provider, [{ ...chat, ...patch }]);
};

/**
 * Arquiva ou desarquiva na conta (o celular acompanha). A lista muda na hora e volta se a rede
 * recusar (a conversa reaparecer é o aviso). Mensagem nova desarquiva pela própria rede, que avisa o sidecar.
 */
export const archiveProviderChat = async (
  provider: ExternalProvider,
  chatId: string,
  archived: boolean,
) => {
  const before = !!store().data[provider].chats[chatId]?.archived;
  updateChat(provider, chatId, { archived });
  if (archived && store().activeChat[provider] === chatId) store().openChat(provider, undefined);
  await call(provider, "chats.archive", { chatId, archived }).catch((error: unknown) => {
    updateChat(provider, chatId, { archived: before });
    console.error("[ARQUIVAR]", error);
  });
};

// ── Mídia, fotos e envio de arquivo ─────────────────────────────────────────────

const avatarRequested = new Set<string>();

/** Foto do contato/grupo: pedida uma vez por sessão; o sidecar guarda em cache no disco. */
export const ensureAvatar = async (provider: ExternalProvider, chatId: string) => {
  const key = `${provider}:${chatId}`;
  if (avatarRequested.has(key) || store().data[provider].chats[chatId]?.avatarPath) return;
  avatarRequested.add(key);
  const result = await call<{ path?: string }>(provider, "avatar", { chatId }).catch(
    () => undefined,
  );
  if (result?.path) updateChat(provider, chatId, { avatarPath: result.path });
};

const MAX_PARALLEL_DOWNLOADS = 3;
/** Figurinha e foto pequena aparecem sozinhas, como no WhatsApp Desktop; o resto espera o clique. */
const AUTO_DOWNLOAD_MAX_BYTES = 5 * 1024 * 1024;
const AUTO_DOWNLOAD_KINDS = new Set<MediaKind>(["sticker", "image"]);
const autoQueue: Array<() => Promise<unknown>> = [];
const autoRequested = new Set<string>();
let autoRunning = 0;

const pumpAuto = () => {
  while (autoRunning < MAX_PARALLEL_DOWNLOADS && autoQueue.length > 0) {
    const task = autoQueue.shift()!;
    autoRunning += 1;
    void task().finally(() => {
      autoRunning -= 1;
      pumpAuto();
    });
  }
};

export const shouldAutoDownload = (message: SidecarMessage) =>
  !!message.media &&
  !message.media.path &&
  AUTO_DOWNLOAD_KINDS.has(message.media.kind) &&
  (message.media.size ?? 0) <= AUTO_DOWNLOAD_MAX_BYTES;

/** Põe qualquer download na mesma fila de 3 (mídia de mensagem e figurinha da conta). */
export const enqueueDownload = <T>(task: () => Promise<T>) =>
  new Promise<T | undefined>((resolve) => {
    autoQueue.push(() => task().then(resolve, () => resolve(undefined)));
    pumpAuto();
  });

/** Baixa em segundo plano (fila de 3), uma vez por mensagem. */
export const autoDownload = (provider: ExternalProvider, message: SidecarMessage) => {
  const key = `${provider}:${message.chatId}:${message.id}`;
  if (!shouldAutoDownload(message) || autoRequested.has(key)) return;
  autoRequested.add(key);
  autoQueue.push(() => downloadMedia(provider, message).catch(() => undefined));
  pumpAuto();
};

/** Baixa a mídia da mensagem (uma vez) e devolve o caminho local. */
export const downloadMedia = async (provider: ExternalProvider, message: SidecarMessage) => {
  if (message.media?.path) return message.media.path;
  const { path } = await call<{ path: string }>(provider, "media.download", {
    chatId: message.chatId,
    messageId: message.id,
  });
  store().addMessages(provider, [
    { ...message, ...(message.media ? { media: { ...message.media, path } } : {}) },
  ]);
  return path;
};

export interface MediaToSend {
  chatId: string;
  path: string;
  kind: MediaKind;
  mime: string;
  fileName?: string;
  caption?: string;
  replyToId?: string;
}

export const sendProviderMedia = async (provider: ExternalProvider, media: MediaToSend) => {
  const message = await call<SidecarMessage>(provider, "messages.sendMedia", { ...media });
  store().addMessages(provider, [message]);
  return message;
};

/** Colado, figurinha ou áudio gravado não têm arquivo: grava um temporário e manda pelo caminho. */
export const sendProviderBytes = async (
  provider: ExternalProvider,
  media: Omit<MediaToSend, "path"> & { bytes: Uint8Array<ArrayBuffer>; name: string },
) => {
  const { bytes, name, ...rest } = media;
  const path = await platform.writeTempFile(name, bytes);
  return sendProviderMedia(provider, { ...rest, path, fileName: rest.fileName ?? name });
};

// ── Presença, digitando, reações, apagar, editar, encaminhar ────────────────────

/** Recursos da segunda leva: se o sidecar ainda não tiver o método, a tela segue sem quebrar. */
const optional = <T>(promise: Promise<T>) => promise.catch(() => undefined);

/**
 * Minha presença em cada rede (`isOnlineOnProvider`): disponível no Fagulha e com a tela dela
 * aberta. Cada rede anuncia só quando muda.
 */
let wantedAvailability: Record<ExternalProvider, boolean> = { whatsapp: false, telegram: false };
let announcedAvailability: Partial<Record<ExternalProvider, boolean>> = {};

const announceOne = async (provider: ExternalProvider) => {
  const available = wantedAvailability[provider];
  if (announcedAvailability[provider] === available) return;
  announcedAvailability = { ...announcedAvailability, [provider]: available };
  await optional(call(provider, "presence.set", { available }));
};

const announceAvailability = async () => {
  if (!getSidecar()) return;
  await Promise.all(allowedProviders().map(announceOne));
};

export const setProviderAvailability = (isAvailable: (provider: ExternalProvider) => boolean) => {
  wantedAvailability = { whatsapp: isAvailable("whatsapp"), telegram: isAvailable("telegram") };
  return announceAvailability();
};

export const subscribePresence = (provider: ExternalProvider, chatId: string) =>
  optional(call(provider, "presence.subscribe", { chatId }));

export const sendTyping = (
  provider: ExternalProvider,
  chatId: string,
  state: TypingInfo["state"],
) => optional(call(provider, "typing.send", { chatId, state }));

export const reactToMessage = (
  provider: ExternalProvider,
  chatId: string,
  messageId: string,
  emoji: string,
) => call(provider, "messages.react", { chatId, messageId, emoji });

/** "Para mim" não gera evento do sidecar (contrato): a tela tira a mensagem sozinha. */
export const deleteMessage = async (
  provider: ExternalProvider,
  chatId: string,
  messageId: string,
  forEveryone: boolean,
) => {
  await call(provider, "messages.delete", { chatId, messageId, forEveryone });
  if (!forEveryone) store().removeMessage(provider, chatId, messageId);
};

export const editMessage = async (
  provider: ExternalProvider,
  chatId: string,
  messageId: string,
  text: string,
) => {
  const message = await call<SidecarMessage>(provider, "messages.edit", {
    chatId,
    messageId,
    text,
  });
  store().addMessages(provider, [message]);
};

export const forwardMessage = async (
  provider: ExternalProvider,
  fromChatId: string,
  messageId: string,
  toChatId: string,
) => {
  const message = await call<SidecarMessage>(provider, "messages.forward", {
    fromChatId,
    messageId,
    toChatId,
  });
  store().addMessages(provider, [message]);
};

// ── Figurinhas da conta ─────────────────────────────────────────────────────────

const stickerListeners = new Set<(provider: ExternalProvider) => void>();

export const onStickersChanged = (listener: (provider: ExternalProvider) => void) => {
  stickerListeners.add(listener);
  return () => void stickerListeners.delete(listener);
};

export const listAccountStickers = (provider: ExternalProvider) =>
  call<StickerItem[]>(provider, "stickers.list");

export const downloadAccountSticker = async (provider: ExternalProvider, id: string) =>
  (await call<{ path: string }>(provider, "stickers.download", { id })).path;

export const sendAccountSticker = async (
  provider: ExternalProvider,
  chatId: string,
  id: string,
  replyToId?: string,
) => {
  const message = await call<SidecarMessage>(provider, "stickers.send", {
    chatId,
    id,
    ...(replyToId ? { replyToId } : {}),
  });
  store().addMessages(provider, [message]);
  return message;
};
