import type { ExternalProvider, SidecarMessage } from "@core/sidecar/sidecarTypes";
import { editMessage } from "@features/providers/providerService";

/** Edição inline da minha mensagem de texto: sem mudança ou vazia, não manda nada. */
export const useEditMessage =
  (provider: ExternalProvider) => async (message: SidecarMessage, text: string) => {
    if (!text.trim() || text === message.text) return;
    await editMessage(provider, message.chatId, message.id, text.trim());
  };
