/** Estado só de tela: aba de provider, aba da lista lateral, diálogos abertos e busca. */
import { create } from "zustand";

export type Provider = "xmpp" | "whatsapp" | "telegram";
export type SidebarTab = "conversations" | "contacts" | "rooms" | "saved";

interface UiStore {
  provider: Provider;
  /** Botões de WhatsApp e Telegram na barra: começam escondidos, Ctrl+B alterna. */
  externalVisible: boolean;
  sidebarTab: SidebarTab;
  search: string;
  massMessageOpen: boolean;
  galleryOpen: boolean;
  searchOpen: boolean;
  /**
   * Mensagem que a busca (ou a citação de uma resposta) quer mostrar: a lista rola até ela e
   * destaca. Pode ser o id da stanza ou o do servidor (a resposta na sala cita o da sala).
   */
  focusMessageId?: string;
  /** JID do contato com a ficha aberta. */
  contactCard?: string;
  /** Ctrl+J: caixa para ir direto a uma conversa. */
  switcherOpen: boolean;
  /** Ctrl+Shift+F: busca em todas as conversas. */
  globalSearchOpen: boolean;
  setProvider(provider: Provider): void;
  toggleExternal(): void;
  setSidebarTab(tab: SidebarTab): void;
  setSearch(search: string): void;
  openMassMessage(): void;
  closeMassMessage(): void;
  toggleGallery(): void;
  setSearchOpen(open: boolean): void;
  focusMessage(id: string | undefined): void;
  openContactCard(jid: string): void;
  closeContactCard(): void;
  setSwitcherOpen(open: boolean): void;
  setGlobalSearchOpen(open: boolean): void;
}

export const useUiStore = create<UiStore>()((set) => ({
  provider: "xmpp",
  externalVisible: false,
  sidebarTab: "conversations",
  search: "",
  massMessageOpen: false,
  galleryOpen: false,
  searchOpen: false,
  switcherOpen: false,
  globalSearchOpen: false,
  // Ir para WhatsApp/Telegram (clique na notificação) mostra os botões, senão a aba some da barra.
  setProvider: (provider) =>
    set((s) => ({ provider, externalVisible: s.externalVisible || provider !== "xmpp" })),
  // Esconder estando no WhatsApp/Telegram volta para o chat da empresa.
  toggleExternal: () =>
    set((s) =>
      s.externalVisible ? { externalVisible: false, provider: "xmpp" } : { externalVisible: true },
    ),
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setSearch: (search) => set({ search }),
  openMassMessage: () => set({ massMessageOpen: true }),
  closeMassMessage: () => set({ massMessageOpen: false }),
  toggleGallery: () => set((s) => ({ galleryOpen: !s.galleryOpen })),
  setSearchOpen: (searchOpen) =>
    set({ searchOpen, ...(searchOpen ? {} : { focusMessageId: undefined }) }),
  focusMessage: (focusMessageId) => set({ focusMessageId }),
  openContactCard: (contactCard) => set({ contactCard }),
  closeContactCard: () => set({ contactCard: undefined }),
  setSwitcherOpen: (switcherOpen) => set({ switcherOpen }),
  setGlobalSearchOpen: (globalSearchOpen) => set({ globalSearchOpen }),
}));
