import { avatarColorOf, initialsOf } from "@core/chat/avatar";
import type { ContactShow } from "@core/xmpp/stanzas/presence";
import { cn } from "@lib/cn";
import { primaryClient, type ClientFamily } from "@core/encryption/encryptionPolicy";
import { ClientBadge } from "@components/ui/ClientBadge";
import { PresenceDot } from "@components/ui/PresenceDot";
import { useAvatarUrl } from "@stores/useAvatarStore";

const SIZES = { sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-12 text-base" } as const;

export const Avatar = ({
  jid,
  name,
  size = "md",
  show,
  group,
  src,
  clients,
}: {
  jid: string;
  name: string;
  size?: keyof typeof SIZES;
  show?: ContactShow;
  group?: boolean;
  /** Foto vinda de fora (WhatsApp/Telegram); sem ela, usa a do vCard pelo JID. */
  src?: string;
  /** Programas que o contato está usando agora (selo no canto inferior esquerdo). */
  clients?: readonly ClientFamily[];
}) => (
  <div className="relative shrink-0">
    <AvatarFace jid={jid} name={name} size={size} group={group} src={src} />
    <AvatarClientBadge clients={clients} />
    {show ? (
      <PresenceDot show={show} className="absolute -right-0.5 -bottom-0.5 ring-2 ring-ink-900" />
    ) : null}
  </div>
);

const AvatarClientBadge = ({ clients }: { clients?: readonly ClientFamily[] }) => {
  const client = clients ? primaryClient(clients) : undefined;
  if (!client || !clients) return null;
  return <ClientBadge client={client} all={clients} className="absolute -bottom-0.5 -left-0.5" />;
};

const AvatarFace = ({
  jid,
  name,
  size,
  group,
  src,
}: {
  jid: string;
  name: string;
  size: keyof typeof SIZES;
  group?: boolean;
  src?: string;
}) => {
  const vcardUrl = useAvatarUrl(jid);
  const url = src ?? vcardUrl;
  const shape = group ? "rounded-xl" : "rounded-full";
  if (url)
    return (
      <img
        src={url}
        alt={name}
        className={cn("object-cover shadow-inner", shape, SIZES[size])}
        draggable={false}
      />
    );
  return (
    <div
      className={cn(
        "flex items-center justify-center bg-gradient-to-br font-semibold text-white shadow-inner",
        shape,
        SIZES[size],
        avatarColorOf(jid),
      )}
    >
      {initialsOf(name)}
    </div>
  );
};
