/** Estado de WhatsApp/Telegram na tela, em funções puras. A store só guarda e chama. */
import type { ProviderStatus, SidecarChat, SidecarMessage } from "@core/sidecar/sidecarTypes";

export interface ProviderData {
  status: ProviderStatus;
  qr?: string;
  chats: Record<string, SidecarChat>;
  chatOrder: string[];
  messages: Record<string, SidecarMessage[]>;
}

export const emptyProviderState = (): ProviderData => ({
  status: { state: "disconnected" },
  chats: {},
  chatOrder: [],
  messages: {},
});

const lastTimestamp = (chat: SidecarChat) => chat.lastMessage?.timestamp ?? 0;

const orderOf = (chats: Record<string, SidecarChat>) =>
  Object.values(chats)
    .toSorted((a, b) => lastTimestamp(b) - lastTimestamp(a))
    .map((c) => c.id);

export const applyChats = (state: ProviderData, chats: readonly SidecarChat[]): ProviderData => {
  const merged = { ...state.chats, ...Object.fromEntries(chats.map((c) => [c.id, c])) };
  return { ...state, chats: merged, chatOrder: orderOf(merged) };
};

/** Mesmo id na mesma conversa substitui (a versão nova vence); id só é único dentro da conversa. */
const mergeInto = (list: readonly SidecarMessage[], incoming: SidecarMessage) => {
  const index = list.findIndex((m) => m.id === incoming.id);
  return index < 0 ? [...list, incoming] : list.with(index, incoming);
};

export const applyMessages = (
  state: ProviderData,
  messages: readonly SidecarMessage[],
): ProviderData => {
  const next = messages.reduce<Record<string, SidecarMessage[]>>(
    (acc, m) => ({ ...acc, [m.chatId]: mergeInto(acc[m.chatId] ?? [], m) }),
    state.messages,
  );
  const sorted = Object.fromEntries(
    Object.entries(next).map(([id, list]) => [
      id,
      list.toSorted((a, b) => a.timestamp - b.timestamp),
    ]),
  );
  return { ...state, messages: sorted };
};

/** Silenciada pela conta; prazo vencido volta a valer. */
export const isMuted = (chat: SidecarChat, now = Date.now()) =>
  !!chat.muted && (chat.mutedUntil === undefined || chat.mutedUntil > now);

/** O número do ícone, como no WhatsApp: silenciada e arquivada não entram. */
export const totalUnread = (state: ProviderData, now = Date.now()) =>
  Object.values(state.chats)
    .filter((c) => !c.archived && !isMuted(c, now))
    .reduce((sum, c) => sum + c.unread, 0);
