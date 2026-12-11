/** Se o próximo envio desta conversa sai cifrado: escolha do cadeado + clientes do contato. */
import { useShallow } from "zustand/react/shallow";
import { resolveEncryption, type ConversationKind } from "@core/encryption/encryptionPolicy";
import { useChatStore } from "@stores/useChatStore";

export const useEffectiveEncryption = (conversationId: string, kind: ConversationKind) => {
  const lock = useChatStore((s) => s.lockOf(conversationId));
  const clients = useChatStore(useShallow((s) => s.clientsOf(conversationId)));
  return { lock, encrypted: resolveEncryption({ lock, kind, clients }) };
};
