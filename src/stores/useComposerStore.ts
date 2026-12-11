/** Anexos esperando o Enter, por conversa (colados, arrastados ou escolhidos no clipe). */
import { create } from "zustand";
import { describePicked, platform, type PickedFile } from "@lib/platform";

export interface Attachment {
  id: string;
  name: string;
  size: number;
  mime: string;
  /** Colado da área de transferência (ou no navegador): os bytes estão na memória. */
  file?: File;
  /** Caminho no disco (arrastado ou escolhido): os bytes ficam lá. */
  path?: string;
  previewUrl?: string;
}

interface ComposerStore {
  attachments: Record<string, Attachment[]>;
  addAttachments(conversationId: string, files: ReadonlyArray<PickedFile>): void;
  removeAttachment(conversationId: string, id: string): void;
  clearAttachments(conversationId: string): void;
}

/** Prévia de imagem: do blob em memória ou do próprio arquivo no disco (sem ler os bytes). */
const previewOf = (picked: PickedFile, mime: string) => {
  if (!mime.startsWith("image/")) return undefined;
  return picked.file ? URL.createObjectURL(picked.file) : platform.fileUrl(picked.path);
};

const toAttachment = (picked: PickedFile): Attachment => {
  const info = describePicked(picked);
  const previewUrl = previewOf(picked, info.mime);
  return {
    id: crypto.randomUUID(),
    ...info,
    ...(picked.file ? { file: picked.file } : {}),
    ...(picked.path ? { path: picked.path } : {}),
    ...(previewUrl ? { previewUrl } : {}),
  };
};

export const useComposerStore = create<ComposerStore>()((set) => ({
  attachments: {},
  addAttachments: (conversationId, files) =>
    set((s) => ({
      attachments: {
        ...s.attachments,
        [conversationId]: [...(s.attachments[conversationId] ?? []), ...files.map(toAttachment)],
      },
    })),
  removeAttachment: (conversationId, id) =>
    set((s) => ({
      attachments: {
        ...s.attachments,
        [conversationId]: (s.attachments[conversationId] ?? []).filter((a) => a.id !== id),
      },
    })),
  // O blob da prévia não é revogado aqui: a mesma imagem continua aparecendo na bolha enviada.
  clearAttachments: (conversationId) =>
    set((s) => ({ attachments: { ...s.attachments, [conversationId]: [] } })),
}));

/** Constante: um `[]` novo a cada leitura faria o React re-renderizar sem parar. */
const NO_ATTACHMENTS: Attachment[] = [];

export const useAttachments = (conversationId: string) =>
  useComposerStore((s) => s.attachments[conversationId] ?? NO_ATTACHMENTS);
