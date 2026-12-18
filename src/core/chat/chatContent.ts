/**
 * O que uma mensagem da conversa mostra: o conteúdo do corpo (protocolo do Dino) ou um arquivo.
 * Arquivo não viaja no corpo (vai por SI + IBB), por isso não faz parte de `MessageContent`.
 */
import type { MessageContent } from "@core/dino/dinoContent";
import type { PollContent } from "@core/chat/poll";

export interface FileContent {
  kind: "file";
  transferId: string;
  name: string;
  size: number;
  mime: string;
}

/** Enquete: corpo legível para quem não entende e o `<poll>` para o Fagulha (`@core/chat/poll`). */
export type ChatContent = MessageContent | FileContent | PollContent;
