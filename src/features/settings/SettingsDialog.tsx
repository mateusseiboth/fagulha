import { Camera, Clock, Loader2, Palmtree } from "lucide-react";
import { AUTO_AWAY_OPTIONS } from "@core/presence/presencePolicy";
import { useRef, useState } from "react";
import { Avatar } from "@components/ui/Avatar";
import { Button } from "@components/ui/Button";
import { Dialog } from "@components/ui/Dialog";
import { cn } from "@lib/cn";
import { useAccountStore } from "@stores/useAccountStore";
import { useSettingsStore } from "@stores/useSettingsStore";
import { changeMyAvatar } from "@features/avatars/avatarService";

const Section = ({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) => (
  <section className="rounded-2xl border border-ink-750 bg-ink-900/60 p-4">
    <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
      <span className="text-ember-400">{icon}</span>
      {title}
    </h3>
    {children}
  </section>
);

const ProfileSection = () => {
  const me = useAccountStore((s) => s.me) ?? "";
  const nick = useAccountStore((s) => s.saved.nick || s.saved.username);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setMessage(undefined);
    try {
      await changeMyAvatar(file);
      setMessage({ ok: true, text: "Foto atualizada." });
    } catch (error) {
      setMessage({
        ok: false,
        text: (error as Error).message || "Não foi possível trocar a foto.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section icon={<Camera className="size-4" />} title="Foto de perfil">
      <div className="flex items-center gap-4">
        <Avatar jid={me} name={nick} size="lg" />
        <div className="flex flex-col gap-1.5">
          <Button
            variant="subtle"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="h-9"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
            Trocar foto
          </Button>
          {message ? (
            <p className={cn("text-xs", message.ok ? "text-emerald-400" : "text-red-300")}>
              {message.text}
            </p>
          ) : null}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
    </Section>
  );
};

const VacationSection = () => {
  const vacation = useSettingsStore((s) => s.vacation);
  const setVacation = useSettingsStore((s) => s.setVacation);

  return (
    <Section icon={<Palmtree className="size-4" />} title="Mensagem automática de férias">
      <label className="mb-3 flex cursor-pointer items-center justify-between gap-3">
        <span className="text-sm text-ink-300">Responder automaticamente</span>
        <button
          role="switch"
          aria-checked={vacation.enabled}
          onClick={() => setVacation({ ...vacation, enabled: !vacation.enabled })}
          className={cn(
            "relative h-6 w-11 rounded-full transition-colors",
            vacation.enabled ? "bg-brand-500" : "bg-ink-700",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform",
              vacation.enabled && "translate-x-5",
            )}
          />
        </button>
      </label>
      <textarea
        value={vacation.text}
        onChange={(e) => setVacation({ ...vacation, text: e.target.value })}
        rows={5}
        placeholder="Olá! Estou de férias até 20/01. Para assuntos urgentes, fale com o suporte."
        className="selectable w-full resize-none rounded-xl border border-ink-700 bg-ink-850 p-3 text-sm outline-none focus:border-brand-500"
      />
      <p className="mt-2 text-xs text-ink-500">
        Vai uma vez por hora para cada pessoa que mandar mensagem direta.
      </p>
    </Section>
  );
};

const AwaySection = () => {
  const awayAfterSeconds = useSettingsStore((s) => s.awayAfterSeconds);
  const setAwayAfterSeconds = useSettingsStore((s) => s.setAwayAfterSeconds);

  return (
    <Section icon={<Clock className="size-4" />} title="Ausente automático">
      <label className="flex items-center justify-between gap-3">
        <span className="text-sm text-ink-300">Ficar ausente depois de</span>
        <select
          value={awayAfterSeconds}
          onChange={(e) => setAwayAfterSeconds(Number(e.target.value))}
          className="rounded-xl border border-ink-700 bg-ink-850 px-3 py-1.5 text-sm outline-none focus:border-brand-500"
        >
          {AUTO_AWAY_OPTIONS.map((o) => (
            <option key={o.seconds} value={o.seconds}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-xs text-ink-500">
        Conta o tempo sem usar o computador, mesmo com o Fagulha minimizado.
      </p>
    </Section>
  );
};

export const SettingsDialog = () => {
  const open = useSettingsStore((s) => s.settingsOpen);
  const close = useSettingsStore((s) => s.closeSettings);
  return (
    <Dialog open={open} onClose={close} title="Configurações">
      <div className="flex flex-col gap-4">
        <ProfileSection />
        <AwaySection />
        <VacationSection />
      </div>
    </Dialog>
  );
};
