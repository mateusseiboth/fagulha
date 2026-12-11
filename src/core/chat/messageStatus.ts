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

const indexOf = (
  messages: ReadonlyArray<{ id: string; serverId?: string }>,
  id: string | undefined,
) => (id === undefined ? -1 : messages.findIndex((m) => m.id === id || m.serverId === id));

/** Mantém o "lido" mais recente: marcador atrasado de uma mensagem antiga não desfaz o novo. */
const newerDisplayed = (
  current: string | undefined,
  next: string,
  messages?: ReadonlyArray<{ id: string; serverId?: string }>,
) => {
  if (!current || !messages) return next;
  return indexOf(messages, next) >= indexOf(messages, current) ? next : current;
};

const MARKER_APPLIERS: Record<
  Marker,
  (
    c: ConversationMarkers,
    id: string,
    messages?: ReadonlyArray<{ id: string }>,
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
  messages?: ReadonlyArray<{ id: string; serverId?: string }>,
): MarkerState => ({
  ...state,
  [conversationId]: MARKER_APPLIERS[marker](
    state[conversationId] ?? { received: {} },
    id,
    messages,
  ),
});

export const statusOf = (
  messages: ReadonlyArray<{ id: string; serverId?: string }>,
  markers: ConversationMarkers | undefined,
  id: string,
): MessageStatus => {
  if (!markers) return "sent";
  if (indexOf(messages, markers.displayed) >= indexOf(messages, id) && indexOf(messages, id) >= 0)
    return "displayed";
  return markers.received[id] ? "received" : "sent";
};
