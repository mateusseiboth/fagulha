import { Briefcase, Loader2, Mail, MessageCircle, Phone, Users } from "lucide-react";
import { summarizePresence } from "@core/chat/contacts";
import { PRESENCE_LABEL } from "@core/chat/preview";
import type { VcardInfo } from "@core/xmpp/stanzas/vcard";
import { Avatar } from "@components/ui/Avatar";
import { Button } from "@components/ui/Button";
import { Dialog } from "@components/ui/Dialog";
import { platform } from "@lib/platform";
import { useChatStore } from "@stores/useChatStore";
import { useUiStore } from "@stores/useUiStore";
import { useContactInfo } from "@features/contacts/useContactInfo";
import { useContactClients } from "@features/sidebar/useContactClients";
import { useConversationTitle } from "@features/sidebar/useConversationTitle";

const Row = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex items-start gap-3 py-1.5 text-sm">
    <span className="mt-0.5 text-ink-500">{icon}</span>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

const jobOf = (info: VcardInfo) =>
  [info.title, info.unit, info.organization].filter(Boolean).join(" · ");

const Details = ({ info }: { info: VcardInfo }) => (
  <div className="mt-4 border-t border-ink-750 pt-3">
    {jobOf(info) ? <Row icon={<Briefcase className="size-4" />}>{jobOf(info)}</Row> : null}
    {info.emails.map((email) => (
      <Row key={email} icon={<Mail className="size-4" />}>
        <button
          onClick={() => void platform.openUrl(`mailto:${email}`)}
          className="selectable text-brand-300 hover:text-brand-200"
        >
          {email}
        </button>
      </Row>
    ))}
    {info.phones.map((phone) => (
      <Row key={`${phone.label}-${phone.number}`} icon={<Phone className="size-4" />}>
        <span className="selectable">{phone.number}</span>
        <span className="ml-2 text-xs text-ink-500">{phone.label}</span>
      </Row>
    ))}
  </div>
);

const Body = ({ jid }: { jid: string }) => {
  const title = useConversationTitle(jid);
  const clients = useContactClients(jid);
  const show = useChatStore((s) => summarizePresence(s.presences, jid));
  const status = useChatStore(
    (s) => Object.values(s.presences[jid] ?? {}).find((p) => p.status)?.status,
  );
  const groups = useChatStore((s) => s.roster.find((c) => c.jid === jid)?.groups ?? []);
  const info = useContactInfo(jid);
  const openConversation = useChatStore((s) => s.openConversation);
  const close = useUiStore((s) => s.closeContactCard);
  const fullName = info.data?.fullName;

  return (
    <div>
      <div className="flex items-center gap-4">
        <Avatar jid={jid} name={title} size="lg" show={show} clients={clients} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{title}</p>
          {fullName && fullName !== title ? (
            <p className="truncate text-sm text-ink-300">{fullName}</p>
          ) : null}
          <p className="selectable truncate text-xs text-ink-500">{jid}</p>
          <p className="mt-0.5 truncate text-xs text-ink-400">
            {PRESENCE_LABEL[show]}
            {status ? ` · ${status}` : ""}
          </p>
        </div>
      </div>
      {groups.length > 0 ? (
        <Row icon={<Users className="size-4" />}>
          <span className="text-ink-300">{groups.join(", ")}</span>
        </Row>
      ) : null}
      {info.isLoading ? (
        <p className="mt-4 flex items-center gap-2 text-xs text-ink-500">
          <Loader2 className="size-4 animate-spin" />
          Buscando a ficha no servidor
        </p>
      ) : null}
      {info.error ? (
        <p className="mt-4 text-xs text-ink-500">Não foi possível buscar a ficha agora.</p>
      ) : null}
      {info.data ? <Details info={info.data} /> : null}
      <div className="mt-5 flex justify-end">
        <Button
          onClick={() => {
            openConversation(jid, "direct");
            useUiStore.getState().setProvider("xmpp");
            close();
          }}
        >
          <MessageCircle className="size-4" />
          Conversar
        </Button>
      </div>
    </div>
  );
};

/** Ficha do contato: presença, grupos e o vCard do servidor. */
export const ContactCard = () => {
  const jid = useUiStore((s) => s.contactCard);
  const close = useUiStore((s) => s.closeContactCard);
  return (
    <Dialog open={!!jid} onClose={close} title="Contato">
      {jid ? <Body jid={jid} /> : null}
    </Dialog>
  );
};
