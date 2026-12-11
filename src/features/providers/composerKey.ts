import type { ExternalProvider } from "@core/sidecar/sidecarTypes";

/** Chave da bandeja de anexos de uma conversa do WhatsApp/Telegram (separada das do XMPP). */
export const composerKey = (provider: ExternalProvider, chatId: string) => `${provider}:${chatId}`;
