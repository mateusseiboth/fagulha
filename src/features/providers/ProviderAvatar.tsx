import { useEffect } from "react";
import type { ExternalProvider, SidecarChat } from "@core/sidecar/sidecarTypes";
import { Avatar } from "@components/ui/Avatar";
import { platform } from "@lib/platform";
import { ensureAvatar } from "@features/providers/providerService";

/** Foto do contato/grupo do WhatsApp/Telegram: pede ao sidecar na primeira vez que aparece na tela. */
export const ProviderAvatar = ({
  provider,
  chat,
  size = "md",
}: {
  provider: ExternalProvider;
  chat: SidecarChat;
  size?: "sm" | "md" | "lg";
}) => {
  useEffect(() => void ensureAvatar(provider, chat.id), [provider, chat.id]);
  return (
    <Avatar
      jid={`${provider}:${chat.id}`}
      name={chat.title || "?"}
      size={size}
      group={chat.kind !== "direct"}
      {...(chat.avatarPath ? { src: platform.fileUrl(chat.avatarPath) } : {})}
    />
  );
};
