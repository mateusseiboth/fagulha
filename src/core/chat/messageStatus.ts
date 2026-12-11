/**
 * Status das minhas mensagens a partir das confirmações (XEP-0333 do Dino e XEP-0184 do Spark).
 * "Lido" marca a mensagem E todas as anteriores; "entregue" vale só para a própria.
 */
import type { Marker } from "@core/xmpp/stanzas/message";

export type MessageStatus = "sent" | "received" | "displayed";

export interface ConversationMarkers {
  received: Record<string, true>;
  displayed?: string;
}

export type MarkerState = Record<string, ConversationMarkers>;

/** O contato pode confirmar pelo id da correção: vale para a mensagem corrigida. */
interface MarkedMessage {
  id: string;
  serverId?: string;
  correctionId?: string;
}

const indexOf = (messages: ReadonlyArray<MarkedMessage>, id: string | undefined) =>
  id === undefined
    ? -1
    : messages.findIndex((m) => [m.id, m.serverId, m.correctionId].includes(id));

/** Mantém o "lido" mais recente: marcador atrasado de uma mensagem antiga não desfaz o novo. */
const newerDisplayed = (
  current: string | undefined,
  next: string,
  messages?: ReadonlyArray<MarkedMessage>,
) => {
  if (!current || !messages) return next;
  return indexOf(messages, next) >= indexOf(messages, current) ? next : current;
};

const MARKER_APPLIERS: Record<
  Marker,
  (
    c: ConversationMarkers,
    id: string,
    messages?: ReadonlyArray<MarkedMessage>,
  ) => ConversationMarkers
> = {
  received: (c, id) => ({ ...c, received: { ...c.received, [id]: true } }),
  acknowledged: (c, id, messages) => ({
    ...c,
    displayed: newerDisplayed(c.displayed, id, messages),
  }),
  displayed: (c, id, messages) => ({ ...c, displayed: newerDisplayed(c.displayed, id, messages) }),
};

export const applyMarker = (
  state: MarkerState,
  { conversationId, id, marker }: { conversationId: string; id: string; marker: Marker },
  messages?: ReadonlyArray<MarkedMessage>,
): MarkerState => ({
  ...state,
  [conversationId]: MARKER_APPLIERS[marker](
    state[conversationId] ?? { received: {} },
    id,
    messages,
  ),
});

type StatusMessage = MarkedMessage & { direction?: "in" | "out" };

/** Resposta do contato depois da minha mensagem: ele viu a conversa, mesmo sem marcador. */
const answeredAfter = (messages: ReadonlyArray<StatusMessage>, index: number) =>
  index >= 0 && messages.slice(index + 1).some((m) => m.direction === "in");

export const statusOf = (
  messages: ReadonlyArray<StatusMessage>,
  markers: ConversationMarkers | undefined,
  id: string,
): MessageStatus => {
  const index = indexOf(messages, id);
  if (answeredAfter(messages, index)) return "displayed";
  if (!markers) return "sent";
  if (index >= 0 && indexOf(messages, markers.displayed) >= index) return "displayed";
  return markers.received[id] ? "received" : "sent";
};
