import { avatarColorOf, initialsOf } from "@core/chat/avatar";
import type { ContactShow } from "@core/xmpp/stanzas/presence";
import { cn } from "@lib/cn";
import { PresenceDot } from "@components/ui/PresenceDot";

const SIZES = { sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-12 text-base" } as const;

export const Avatar = ({
  jid,
  name,
  size = "md",
  show,
  group,
}: {
  jid: string;
  name: string;
  size?: keyof typeof SIZES;
  show?: ContactShow;
  group?: boolean;
}) => (
  <div className="relative shrink-0">
    <div
      className={cn(
        "flex items-center justify-center bg-gradient-to-br font-semibold text-white shadow-inner",
        group ? "rounded-xl" : "rounded-full",
        SIZES[size],
        avatarColorOf(jid),
      )}
    >
      {initialsOf(name)}
    </div>
    {show ? (
      <PresenceDot show={show} className="absolute -right-0.5 -bottom-0.5 ring-2 ring-ink-900" />
    ) : null}
  </div>
);
