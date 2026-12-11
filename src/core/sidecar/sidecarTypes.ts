/** Tipos do contrato do sidecar (docs/sidecar-protocol.md). */
export type ExternalProvider = "whatsapp" | "telegram";

export type ProviderState =
  | "disconnected"
  | "connecting"
  | "pairing"
  | "code_required"
  | "password_required"
  | "connected";

export interface ProviderStatus {
  state: ProviderState;
  account?: { id: string; name: string };
}

export interface SidecarMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  fromMe: boolean;
  timestamp: number;
  text?: string;
  replyTo?: { id: string; text?: string };
  media?: {
    kind: "image" | "sticker" | "audio" | "video" | "document";
    mime: string;
    fileName?: string;
  };
}

export interface SidecarChat {
  id: string;
  title: string;
  kind: "direct" | "group" | "channel";
  unread: number;
  lastMessage?: SidecarMessage;
}
