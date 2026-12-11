/** Estado só de tela: aba de provider, aba da lista lateral, diálogos abertos e busca. */
import { create } from "zustand";

export type Provider = "xmpp" | "whatsapp" | "telegram";
export type SidebarTab = "conversations" | "contacts" | "rooms";

interface UiStore {
  provider: Provider;
  sidebarTab: SidebarTab;
  search: string;
  massMessageOpen: boolean;
  galleryOpen: boolean;
  searchOpen: boolean;
  /** Mensagem que a busca quer mostrar: a lista rola até ela e destaca. */
  focusMessageId?: string;
  setProvider(provider: Provider): void;
  setSidebarTab(tab: SidebarTab): void;
  setSearch(search: string): void;
  openMassMessage(): void;
  closeMassMessage(): void;
  toggleGallery(): void;
  setSearchOpen(open: boolean): void;
  focusMessage(id: string | undefined): void;
}

export const useUiStore = create<UiStore>()((set) => ({
  provider: "xmpp",
  sidebarTab: "conversations",
  search: "",
  massMessageOpen: false,
  galleryOpen: false,
  searchOpen: false,
  setProvider: (provider) => set({ provider }),
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setSearch: (search) => set({ search }),
  openMassMessage: () => set({ massMessageOpen: true }),
  closeMassMessage: () => set({ massMessageOpen: false }),
  toggleGallery: () => set((s) => ({ galleryOpen: !s.galleryOpen })),
  setSearchOpen: (searchOpen) =>
    set({ searchOpen, ...(searchOpen ? {} : { focusMessageId: undefined }) }),
  focusMessage: (focusMessageId) => set({ focusMessageId }),
}));
