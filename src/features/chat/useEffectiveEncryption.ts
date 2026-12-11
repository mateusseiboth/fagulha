/** Se o próximo envio desta conversa sai cifrado: escolha do cadeado + clientes do contato. */
import { useShallow } from "zustand/react/shallow";
import {
  isCryptoUser,
  resolveEncryption,
  type ConversationKind,
} from "@core/encryption/encryptionPolicy";
import { useAccountStore } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";

export const useEffectiveEncryption = (conversationId: string, kind: ConversationKind) => {
  const lock = useChatStore((s) => s.lockOf(conversationId));
  const clients = useChatStore(useShallow((s) => s.clientsOf(conversationId)));
  const me = useAccountStore((s) => s.me) ?? "";
  return {
    lock,
    /** Só os usuários da lista restrita veem o cadeado. */
    available: isCryptoUser(me),
    encrypted: resolveEncryption({ lock, kind, clients, me, peer: conversationId }),
  };
};
