/** Fotos de perfil: hash de cada contato (lembrado), URL pronta para exibir e o hash da minha. */
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface AvatarStore {
  hashes: Record<string, string>;
  urls: Record<string, string>;
  myHash?: string;
  setHash(jid: string, hash: string | undefined): void;
  setUrl(hash: string, url: string): void;
  setMyHash(hash: string | undefined): void;
}

export const useAvatarStore = create<AvatarStore>()(
  persist(
    (set) => ({
      hashes: {},
      urls: {},
      setHash: (jid, hash) =>
        set((s) => {
          const { [jid]: _old, ...others } = s.hashes;
          return { hashes: hash ? { ...others, [jid]: hash } : others };
        }),
      setUrl: (hash, url) => set((s) => ({ urls: { ...s.urls, [hash]: url } })),
      setMyHash: (myHash) => set({ myHash }),
    }),
    { name: "fagulha.avatars", partialize: (s) => ({ hashes: s.hashes, myHash: s.myHash }) },
  ),
);

export const useAvatarUrl = (jid: string) => useAvatarStore((s) => s.urls[s.hashes[jid] ?? ""]);
