/** Linha de status do contato no WhatsApp/Telegram: digitando, online ou visto por último. */
import { formatListTime, formatMessageTime } from "@core/chat/preview";

export type TypingState = "composing" | "recording" | "paused";

export interface TypingInfo {
  state: TypingState;
  senderName: string;
  at: number;
}

export interface PresenceInfo {
  online: boolean;
  lastSeen?: number;
}

/** Nem todo cliente avisa que parou de digitar: depois disso o "digitando" some sozinho. */
export const TYPING_EXPIRES_MS = 12_000;

const TYPING_TEXT: Record<
  Exclude<TypingState, "paused">,
  { direct: string; group: (name: string) => string }
> = {
  composing: { direct: "digitando…", group: (name) => `${name} está digitando…` },
  recording: { direct: "gravando áudio…", group: (name) => `${name} está gravando áudio…` },
};

const describeTyping = (typing: TypingInfo | undefined, now: number, group: boolean) => {
  if (!typing || typing.state === "paused" || now - typing.at > TYPING_EXPIRES_MS) return undefined;
  const text = TYPING_TEXT[typing.state];
  return group ? text.group(typing.senderName) : text.direct;
};

const describeLastSeen = (lastSeen: number, now: number) => {
  const label = formatListTime(lastSeen, now);
  if (label === "Ontem") return `visto por último ontem às ${formatMessageTime(lastSeen)}`;
  if (label.includes(":")) return `visto por último hoje às ${label}`;
  return `visto por último em ${label}`;
};

const describePresence = (presence: PresenceInfo | undefined, now: number) => {
  if (!presence) return undefined;
  if (presence.online) return "online";
  return presence.lastSeen ? describeLastSeen(presence.lastSeen, now) : undefined;
};

export const describeContactStatus = ({
  typing,
  presence,
  now,
  group,
}: {
  typing?: TypingInfo;
  presence?: PresenceInfo;
  now: number;
  group: boolean;
}) => describeTyping(typing, now, group) ?? describePresence(presence, now);
