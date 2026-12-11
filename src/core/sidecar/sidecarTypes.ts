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
  media?: SidecarMedia;
  /** Só nas minhas: enviada, entregue ou lida. */
  status?: "sent" | "delivered" | "read";
  reactions?: Array<{ emoji: string; senderId: string; senderName: string; fromMe: boolean }>;
  edited?: boolean;
  deleted?: boolean;
  forwarded?: boolean;
}

export interface SidecarMember {
  id: string;
  name: string;
  admin: boolean;
}

export type MediaKind = "image" | "sticker" | "audio" | "voice" | "video" | "document";

export interface SidecarMedia {
  kind: MediaKind;
  mime: string;
  fileName?: string;
  size?: number;
  durationSeconds?: number;
  width?: number;
  height?: number;
  /** Miniatura JPEG em base64 que já vem na mensagem (WhatsApp). */
  thumbnail?: string;
  /** Caminho local, se já baixado ou se fui eu que enviei. */
  path?: string;
  caption?: string;
}

export interface SidecarChat {
  id: string;
  title: string;
  kind: "direct" | "group" | "channel";
  unread: number;
  lastMessage?: SidecarMessage;
  /** Foto já baixada (JPEG). */
  avatarPath?: string;
  /** Silenciada na conta. */
  muted?: boolean;
  /** Até quando (epoch ms); ausente = para sempre. */
  mutedUntil?: number;
  archived?: boolean;
}

/** Figurinha da própria conta (favorita, recente ou de pacote). */
export interface StickerItem {
  id: string;
  group: "favorite" | "recent" | "set";
  setTitle?: string;
  mime: string;
  animated?: boolean;
  width?: number;
  height?: number;
  path?: string;
  thumbnail?: string;
}
