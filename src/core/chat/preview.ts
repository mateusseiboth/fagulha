/** Textos de tela derivados do conteúdo: prévia de uma linha, rótulos de presença e erro de login. */
import type { ChatContent } from "@core/chat/chatContent";
import type { DinoEvent } from "@core/dino/dinoContent";
import { hideSpoilers } from "@core/chat/markdown";
import type { ContactShow } from "@core/xmpp/stanzas/presence";

const EVENT_PREVIEW: Record<DinoEvent, string> = {
  attention: "Chamou sua atenção",
  party: "Mandou uma festa",
  space: "Mandou uma viagem espacial",
};

const PREVIEW_BY_KIND: {
  [K in ChatContent["kind"]]: (c: Extract<ChatContent, { kind: K }>) => string;
} = {
  text: (c) =>
    hideSpoilers(c.text.replace(/```\w*\n[\s\S]*?```/g, "[código]"))
      .replace(/\s+/g, " ")
      .trim(),
  sticker: () => "Figurinha",
  event: (c) => EVENT_PREVIEW[c.event],
  file: (c) => `📎 ${c.name}`,
  poll: (c) => `📊 ${c.question}`,
};

export const previewOf = (content: ChatContent) =>
  (PREVIEW_BY_KIND[content.kind] as (c: ChatContent) => string)(content);

export const PRESENCE_LABEL: Record<ContactShow, string> = {
  chat: "Disponível para conversar",
  online: "Disponível",
  away: "Ausente",
  xa: "Ausente há muito tempo",
  dnd: "Ocupado",
  offline: "Offline",
};

const LOGIN_ERRORS: Record<string, string> = {
  "not-authorized": "Usuário ou senha incorretos.",
  "account-disabled": "Conta desativada. Fale com o suporte.",
  InsecureLoginError: "O servidor não oferece login seguro. Fale com o suporte.",
};

export const describeLoginError = (error: { condition?: string; name?: string }) =>
  LOGIN_ERRORS[error.condition ?? ""] ??
  LOGIN_ERRORS[error.name ?? ""] ??
  "Não foi possível conectar. Confira o endereço do servidor e a rede.";

const startOfDay = (ts: number) => new Date(ts).setHours(0, 0, 0, 0);
const DAY_MS = 86_400_000;

const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

/** Horário da lista lateral: hoje a hora, ontem "Ontem", antes a data. */
export const formatListTime = (ts: number, now = Date.now()) => {
  const days = Math.round((startOfDay(now) - startOfDay(ts)) / DAY_MS);
  if (days <= 0) return timeFormat.format(ts);
  if (days === 1) return "Ontem";
  return dateFormat.format(ts);
};

export const formatMessageTime = (ts: number) => timeFormat.format(ts);
