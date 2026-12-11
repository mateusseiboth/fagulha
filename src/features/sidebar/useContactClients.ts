/** Programas que o contato está usando agora (só recursos conectados), para o selo da foto. */
import { useShallow } from "zustand/react/shallow";
import { detectClientFamily } from "@core/encryption/encryptionPolicy";
import { useChatStore } from "@stores/useChatStore";

export const useContactClients = (jid: string) =>
  useChatStore(
    useShallow((s) =>
      Object.values(s.presences[jid] ?? {})
        .filter((p) => p.show !== "offline")
        .map(detectClientFamily),
    ),
  );
