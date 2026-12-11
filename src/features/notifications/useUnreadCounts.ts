import type { UnreadCounts } from "@core/chat/unreadBadge";
import { countUnread } from "@core/chat/unreadBadge";
import { totalUnread } from "@core/sidecar/providerReducer";
import { useChatStore } from "@stores/useChatStore";
import { useProviderStore } from "@stores/useProviderStore";

/** Não lidas de cada serviço. */
export const useUnreadCounts = (): UnreadCounts => ({
  xmpp: useChatStore((s) => countUnread(s.conversations)),
  whatsapp: useProviderStore((s) => totalUnread(s.data.whatsapp)),
  telegram: useProviderStore((s) => totalUnread(s.data.telegram)),
});
