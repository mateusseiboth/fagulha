/**
 * Encaminhar mensagens do chat da empresa: quais dá para encaminhar, em que ordem e quem aparece
 * como autor ("Encaminhada de Fulano"). Mensagem já encaminhada mantém o autor de verdade.
 */
import type { ChatContent } from "@core/chat/chatContent";
import type { ChatMessage, ForwardRef } from "@core/xmpp/stanzas/message";

export const buildForwardFallback = (name: string) => `Encaminhada de ${name}:\n`;

/** Efeito não faz sentido encaminhar; arquivo não se encaminha (decisão do dono); enquete também não. */
const FORWARDABLE: Record<ChatContent["kind"], boolean> = {
  text: true,
  sticker: true,
  event: false,
  file: false,
  // Os votos ficam presos à enquete original: uma cópia começaria zerada.
  poll: false,
};

export const isForwardable = (message: ChatMessage) => FORWARDABLE[message.content.kind];

const bare = (jid: string) => jid.split("/")[0] ?? jid;

const AUTHOR_BY_TYPE: Record<
  "groupchat" | "chat",
  (message: ChatMessage, nameOf: (jid: string) => string) => ForwardRef
> = {
  groupchat: (m) => ({ jid: m.from, name: m.senderName ?? m.from.split("/")[1] ?? m.from }),
  chat: (m, nameOf) => ({ jid: bare(m.from), name: nameOf(bare(m.from)) }),
};

export const forwardRefOf = (
  message: ChatMessage,
  { me, nameOf }: { me: string; nameOf: (jid: string) => string },
): ForwardRef => {
  if (message.forwardedFrom) return message.forwardedFrom;
  if (message.direction === "out") return { jid: bare(me), name: nameOf(bare(me)) };
  return AUTHOR_BY_TYPE[message.type === "groupchat" ? "groupchat" : "chat"](message, nameOf);
};

export const pickForForward = (messages: readonly ChatMessage[], selected: ReadonlySet<string>) =>
  messages
    .filter((m) => selected.has(m.id) && isForwardable(m))
    .toSorted((a, b) => a.timestamp - b.timestamp);
