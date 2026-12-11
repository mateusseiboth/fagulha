/** WhatsApp e Telegram na tela. Separado do XMPP de propósito: nada é compartilhado entre eles. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  applyChats,
  applyMessages,
  emptyProviderState,
  type ProviderData,
} from "@core/sidecar/providerReducer";
import type { PresenceInfo, TypingInfo } from "@core/sidecar/providerPresence";
import type {
  ExternalProvider,
  ProviderStatus,
  SidecarChat,
  SidecarMessage,
} from "@core/sidecar/sidecarTypes";

interface ProviderStore {
  /** O sidecar está rodando (falso no navegador e se ele não subiu). */
  available: boolean;
  data: Record<ExternalProvider, ProviderData>;
  activeChat: Partial<Record<ExternalProvider, string>>;
  /** Conectado da última vez: ao abrir o app, reconecta sozinho. */
  wanted: Record<ExternalProvider, boolean>;
  error: Partial<Record<ExternalProvider, string>>;
  typing: Record<ExternalProvider, Record<string, TypingInfo>>;
  presence: Record<ExternalProvider, Record<string, PresenceInfo>>;
  setTyping(provider: ExternalProvider, chatId: string, typing: TypingInfo | undefined): void;
  setPresence(provider: ExternalProvider, chatId: string, presence: PresenceInfo): void;
  /** Já subiu alguma vez: reinício do serviço não troca a tela (só mostra um aviso). */
  everAvailable: boolean;
  /** Campos do login guardados fora do componente: a tela redesenhar não apaga o que foi digitado. */
  loginDraft: Record<string, string>;
  setLoginDraft(field: string, value: string): void;
  setAvailable(available: boolean): void;
  setStatus(provider: ExternalProvider, status: ProviderStatus): void;
  setQr(provider: ExternalProvider, qr: string | undefined): void;
  setChats(provider: ExternalProvider, chats: readonly SidecarChat[]): void;
  addMessages(provider: ExternalProvider, messages: readonly SidecarMessage[]): void;
  openChat(provider: ExternalProvider, chatId: string | undefined): void;
  removeMessage(provider: ExternalProvider, chatId: string, messageId: string): void;
  /** Conversa que saiu da tela fica só com as últimas mensagens (memória). */
  trimMessages(provider: ExternalProvider, chatId: string, keep: number): void;
  setWanted(provider: ExternalProvider, wanted: boolean): void;
  setError(provider: ExternalProvider, error: string | undefined): void;
}

const updateData = (
  s: ProviderStore,
  provider: ExternalProvider,
  change: (d: ProviderData) => ProviderData,
) => ({
  data: { ...s.data, [provider]: change(s.data[provider]) },
});

export const useProviderStore = create<ProviderStore>()(
  persist(
    (set) => ({
      available: false,
      data: { whatsapp: emptyProviderState(), telegram: emptyProviderState() },
      activeChat: {},
      wanted: { whatsapp: false, telegram: false },
      error: {},
      everAvailable: false,
      typing: { whatsapp: {}, telegram: {} },
      presence: { whatsapp: {}, telegram: {} },
      setTyping: (provider, chatId, typing) =>
        set((s) => {
          const { [chatId]: _old, ...others } = s.typing[provider];
          return {
            typing: { ...s.typing, [provider]: typing ? { ...others, [chatId]: typing } : others },
          };
        }),
      setPresence: (provider, chatId, presence) =>
        set((s) => ({
          presence: { ...s.presence, [provider]: { ...s.presence[provider], [chatId]: presence } },
        })),
      loginDraft: {},
      setLoginDraft: (field, value) =>
        set((s) => ({ loginDraft: { ...s.loginDraft, [field]: value } })),
      setAvailable: (available) =>
        set((s) => ({ available, everAvailable: s.everAvailable || available })),
      setStatus: (provider, status) =>
        set((s) =>
          updateData(s, provider, (d) => ({
            ...d,
            status,
            ...(status.state === "pairing" ? {} : { qr: undefined }),
          })),
        ),
      setQr: (provider, qr) => set((s) => updateData(s, provider, (d) => ({ ...d, qr }))),
      setChats: (provider, chats) =>
        set((s) => updateData(s, provider, (d) => applyChats(d, chats))),
      addMessages: (provider, messages) =>
        set((s) => updateData(s, provider, (d) => applyMessages(d, messages))),
      removeMessage: (provider, chatId, messageId) =>
        set((s) =>
          updateData(s, provider, (d) => ({
            ...d,
            messages: {
              ...d.messages,
              [chatId]: (d.messages[chatId] ?? []).filter((m) => m.id !== messageId),
            },
          })),
        ),
      trimMessages: (provider, chatId, keep) =>
        set((s) =>
          updateData(s, provider, (d) => {
            const list = d.messages[chatId];
            if (!list || list.length <= keep) return d;
            return { ...d, messages: { ...d.messages, [chatId]: list.slice(-keep) } };
          }),
        ),
      openChat: (provider, chatId) =>
        set((s) => ({ activeChat: { ...s.activeChat, [provider]: chatId } })),
      setWanted: (provider, wanted) =>
        set((s) => ({ wanted: { ...s.wanted, [provider]: wanted } })),
      setError: (provider, error) => set((s) => ({ error: { ...s.error, [provider]: error } })),
    }),
    { name: "fagulha.providers", partialize: (s) => ({ wanted: s.wanted }) },
  ),
);
