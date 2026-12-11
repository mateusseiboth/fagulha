/**
 * Edição de mensagem (XEP-0308): quem pode editar, qual mensagem a correção troca e como ela entra.
 * Puro: o reducer das conversas usa daqui.
 */
import type { ChatMessage } from "@core/xmpp/stanzas/message";

/** Só o texto que EU escrevi: encaminhada é de outra pessoa. */
export const isEditable = (message: ChatMessage) =>
  message.direction === "out" && message.content.kind === "text" && !message.forwardedFrom;

export const isEdited = (message: ChatMessage) => !!message.editedAt || !!message.replaces;

/** A correção aponta sempre para a PRIMEIRA versão, mesmo na segunda edição. */
export const originalIdOf = (message: ChatMessage) => message.replaces ?? message.id;

/** Ninguém corrige mensagem de outro: na sala vale o apelido; na direta, o lado da conversa. */
const isSameAuthor = (a: ChatMessage, b: ChatMessage) =>
  a.direction === b.direction &&
  (a.direction === "out" || a.type !== "groupchat" || a.from === b.from);

/** Há cliente que aponta para a última correção em vez da original: vale também. */
export const isCorrectionOf = (correction: ChatMessage, target: ChatMessage) =>
  !!correction.replaces &&
  isSameAuthor(correction, target) &&
  [target.id, target.correctionId, target.replaces].includes(correction.replaces);

/** Momento do texto que está na tela. Correção que chegou antes da original é ela mesma um texto. */
const versionOf = (message: ChatMessage) =>
  message.editedAt ?? (message.replaces ? message.timestamp : 0);

/** Histórico é lido de trás para frente: a correção antiga aparece depois da nova e não a desfaz. */
export const isStaleCorrection = (target: ChatMessage, correction: ChatMessage) =>
  correction.timestamp < versionOf(target);

/** Troca o texto e mantém lugar, horário, resposta citada e confirmações da original. */
export const applyCorrection = (target: ChatMessage, correction: ChatMessage): ChatMessage => ({
  ...target,
  content: correction.content,
  encrypted: correction.encrypted,
  editedAt: correction.timestamp,
  correctionId: correction.id,
});
