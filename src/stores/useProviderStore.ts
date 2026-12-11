/** WhatsApp e Telegram na tela. Separado do XMPP de propósito: nada é compartilhado entre eles. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  applyChats,
  applyMessages,
  emptyProviderState,
  type ProviderData,
} from "@core/sidecar/providerReducer";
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
  setAvailable(available: boolean): void;
  setStatus(provider: ExternalProvider, status: ProviderStatus): void;
  setQr(provider: ExternalProvider, qr: string | undefined): void;
  setChats(provider: ExternalProvider, chats: readonly SidecarChat[]): void;
  addMessages(provider: ExternalProvider, messages: readonly SidecarMessage[]): void;
  openChat(provider: ExternalProvider, chatId: string | undefined): void;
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
      setAvailable: (available) => set({ available }),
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
      openChat: (provider, chatId) =>
        set((s) => ({ activeChat: { ...s.activeChat, [provider]: chatId } })),
      setWanted: (provider, wanted) =>
        set((s) => ({ wanted: { ...s.wanted, [provider]: wanted } })),
      setError: (provider, error) => set((s) => ({ error: { ...s.error, [provider]: error } })),
    }),
    { name: "fagulha.providers", partialize: (s) => ({ wanted: s.wanted }) },
  ),
);
