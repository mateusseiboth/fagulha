/** Anexos esperando o Enter, por conversa (colados, arrastados ou escolhidos no clipe). */
import { create } from "zustand";

export interface Attachment {
  id: string;
  file: File;
  /** Caminho no disco (arrastado ou escolhido). Colado da área de transferência não tem. */
  path?: string;
  previewUrl?: string;
}

interface ComposerStore {
  attachments: Record<string, Attachment[]>;
  addAttachments(conversationId: string, files: ReadonlyArray<{ file: File; path?: string }>): void;
  removeAttachment(conversationId: string, id: string): void;
  clearAttachments(conversationId: string): void;
}

const toAttachment = ({ file, path }: { file: File; path?: string }): Attachment => ({
  id: crypto.randomUUID(),
  file,
  ...(path ? { path } : {}),
  ...(file.type.startsWith("image/") ? { previewUrl: URL.createObjectURL(file) } : {}),
});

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
