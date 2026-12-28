/** Conta XMPP: dados de login (sem senha, que vai para o cofre do sistema) e estado da conexão. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { buildConfig } from "@core/build/buildConfig";

export type ConnectionStatus = "offline" | "connecting" | "online" | "reconnecting" | "error";

export interface SavedAccount {
  service: string;
  domain: string;
  username: string;
  nick: string;
  remember: boolean;
}

export const DEFAULT_ACCOUNT: SavedAccount = {
  service: buildConfig.service,
  domain: buildConfig.domain,
  username: "",
  nick: "",
  remember: true,
};

interface AccountStore {
  saved: SavedAccount;
  status: ConnectionStatus;
  me?: string;
  error?: string;
  setSaved(saved: SavedAccount): void;
  setStatus(status: ConnectionStatus, error?: string): void;
  setMe(me: string | undefined): void;
}

/** A conta que está usando o app agora (`usuário@domínio`). */
export const currentAccount = () => {
  const { username, domain } = useAccountStore.getState().saved;
  return `${username}@${domain}`;
};

export const useAccountStore = create<AccountStore>()(
  persist(
    (set) => ({
      saved: DEFAULT_ACCOUNT,
      status: "offline",
      setSaved: (saved) => set({ saved }),
      setStatus: (status, error) => set({ status, error }),
      setMe: (me) => set({ me }),
    }),
    { name: "fagulha.account", partialize: (s) => ({ saved: s.saved }) },
  ),
);
