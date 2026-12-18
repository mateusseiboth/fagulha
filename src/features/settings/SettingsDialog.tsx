import {
  Bell,
  Camera,
  Check,
  Clock,
  Download,
  FolderDown,
  History,
  KeyRound,
  Link2,
  Loader2,
  Palette,
  Palmtree,
  Power,
} from "lucide-react";
import { ACCENT_LABELS, ACCENTS } from "@core/theme/accent";
import { AUTO_AWAY_OPTIONS } from "@core/presence/presencePolicy";
import { useRef, useState } from "react";
import { Avatar } from "@components/ui/Avatar";
import { Button } from "@components/ui/Button";
import { Dialog } from "@components/ui/Dialog";
import { cn } from "@lib/cn";
import { useAccountStore } from "@stores/useAccountStore";
import { useSettingsStore } from "@stores/useSettingsStore";
import { changeMyAvatar } from "@features/avatars/avatarService";
import { useChangePassword } from "@features/auth/useXmppLogin";
import { useAutostart } from "@features/settings/useAutostart";
import { useDownloadFolder } from "@features/settings/useDownloadFolder";
import { useAppVersion, useAvailableUpdate } from "@features/update/useAppUpdate";
import { useImportSpark, type SparkImportResult } from "@features/spark/useImportSpark";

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

const Switch = ({
  on,
  onToggle,
  disabled,
}: {
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) => (
  <button
    role="switch"
    aria-checked={on}
    disabled={disabled}
    onClick={onToggle}
    className={cn(
      "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50",
      on ? "bg-brand-500" : "bg-ink-700",
    )}
  >
    <span
      className={cn(
        "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform",
        on && "translate-x-5",
      )}
    />
  </button>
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
        <Switch
          on={vacation.enabled}
          onToggle={() => setVacation({ ...vacation, enabled: !vacation.enabled })}
        />
      </label>
      <textarea
        spellCheck
        lang="pt-BR"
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

const StartupSection = () => {
  const autostart = useAutostart();
  const enabled = !!autostart.data;
  return (
    <Section icon={<Power className="size-4" />} title="Iniciar com o sistema">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-sm text-ink-300">
          Abrir o Fagulha na bandeja ao ligar o computador
        </span>
        <Switch
          on={enabled}
          disabled={autostart.isLoading || autostart.toggle.isPending}
          onToggle={() => autostart.toggle.mutate(!enabled)}
        />
      </label>
      {autostart.toggle.error ? (
        <p className="mt-2 text-xs text-red-300">Não foi possível mudar. Tente de novo.</p>
      ) : null}
    </Section>
  );
};

const LinkPreviewSection = () => {
  const enabled = useSettingsStore((s) => s.linkPreviews);
  const toggle = useSettingsStore((s) => s.toggleLinkPreviews);
  return (
    <Section icon={<Link2 className="size-4" />} title="Prévia de links">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-sm text-ink-300">
          Mostrar título e imagem dos links nas conversas
        </span>
        <Switch on={enabled} onToggle={toggle} />
      </label>
    </Section>
  );
};

const NotificationSection = () => {
  const enabled = useSettingsStore((s) => s.notificationText);
  const toggle = useSettingsStore((s) => s.toggleNotificationText);
  return (
    <Section icon={<Bell className="size-4" />} title="Notificações">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-sm text-ink-300">Mostrar o texto da mensagem na notificação</span>
        <Switch on={enabled} onToggle={toggle} />
      </label>
    </Section>
  );
};

const DownloadFolderSection = () => {
  const folder = useDownloadFolder();
  // No navegador quem escolhe a pasta é o próprio navegador: a seção não aparece.
  if (!folder.data) return null;
  const busy = folder.pick.isPending || folder.reset.isPending;
  const failed = folder.pick.error ?? folder.reset.error;
  return (
    <Section icon={<FolderDown className="size-4" />} title="Arquivos recebidos">
      <p className="selectable text-sm break-all text-ink-300">{folder.data.path}</p>
      <div className="mt-3 flex justify-end gap-2">
        {folder.data.custom ? (
          <Button
            variant="subtle"
            className="h-9"
            disabled={busy}
            onClick={() => folder.reset.mutate()}
          >
            Voltar para a padrão
          </Button>
        ) : null}
        <Button
          variant="subtle"
          className="h-9"
          disabled={busy}
          onClick={() => folder.pick.mutate()}
        >
          Escolher pasta
        </Button>
      </div>
      {failed ? (
        <p className="mt-2 text-xs text-red-300">Não foi possível mudar a pasta. Tente de novo.</p>
      ) : null}
    </Section>
  );
};

const AccentSection = () => {
  const accent = useSettingsStore((s) => s.accent);
  const setAccent = useSettingsStore((s) => s.setAccent);
  return (
    <Section icon={<Palette className="size-4" />} title="Cor de destaque">
      <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Cor de destaque">
        {ACCENTS.map((id) => (
          <button
            key={id}
            role="radio"
            aria-checked={accent === id}
            aria-label={ACCENT_LABELS[id]}
            title={ACCENT_LABELS[id]}
            data-accent={id}
            onClick={() => setAccent(id)}
            className={cn(
              "grid size-9 place-items-center rounded-full bg-brand-500 text-white transition-transform hover:scale-110",
              accent === id && "ring-2 ring-ink-100 ring-offset-2 ring-offset-ink-900",
            )}
          >
            {accent === id ? <Check className="size-4" /> : null}
          </button>
        ))}
      </div>
    </Section>
  );
};

type UpdateCheck = ReturnType<typeof useAvailableUpdate>;
type UpdateStatus = "checking" | "error" | "available" | "latest" | "idle";

const statusOf = (check: UpdateCheck): UpdateStatus => {
  if (check.isFetching) return "checking";
  if (check.isError) return "error";
  if (check.data) return "available";
  return check.isFetched ? "latest" : "idle";
};

const UPDATE_STATUS_TEXT: Record<UpdateStatus, (check: UpdateCheck) => string> = {
  checking: () => "Procurando atualização...",
  error: () => "Não foi possível verificar agora. Tente de novo mais tarde.",
  available: (check) => `Versão ${check.data?.version} disponível. Use o aviso no canto da tela.`,
  latest: () => "Você está na versão mais recente.",
  idle: () => "",
};

const UpdateSection = () => {
  const version = useAppVersion();
  const check = useAvailableUpdate();
  const status = statusOf(check);
  return (
    <Section icon={<Download className="size-4" />} title="Atualizações">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-ink-300">
          {version.data ? `Fagulha ${version.data}` : "Fagulha"}
        </span>
        <Button
          variant="subtle"
          className="h-9"
          disabled={status === "checking"}
          onClick={() => void check.refetch()}
        >
          Procurar atualização
        </Button>
      </div>
      {status === "idle" ? null : (
        <p className="mt-2 text-xs text-ink-400">{UPDATE_STATUS_TEXT[status](check)}</p>
      )}
    </Section>
  );
};

const sparkResultText = (result: SparkImportResult) => {
  if (result.files === 0) return "Nenhum histórico do Spark nessa pasta.";
  if (result.conversations === 0) return "Os arquivos não têm conversas desta conta.";
  return `${result.conversations} conversas: ${result.added} mensagens importadas, ${result.onServer} já estavam no servidor.`;
};

const SparkImportSection = () => {
  const importSpark = useImportSpark();
  return (
    <Section icon={<History className="size-4" />} title="Histórico do Spark">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-ink-300">
          Escolha a pasta de histórico do Spark. As conversas aparecem com cada contato.
        </span>
        <Button
          variant="subtle"
          className="h-9 shrink-0"
          disabled={importSpark.isPending}
          onClick={() => importSpark.mutate()}
        >
          {importSpark.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
          Importar
        </Button>
      </div>
      {importSpark.data ? (
        <p className="mt-2 text-xs text-ink-400">{sparkResultText(importSpark.data)}</p>
      ) : null}
      {importSpark.error ? (
        <p className="mt-2 text-xs text-red-300">
          {importSpark.error.message || "Não foi possível importar. Tente de novo."}
        </p>
      ) : null}
    </Section>
  );
};

const PASSWORD_INPUT =
  "selectable h-10 w-full rounded-xl border border-ink-700 bg-ink-850 px-3 text-sm outline-none focus:border-brand-500";

const EMPTY_PASSWORDS = { current: "", next: "", confirm: "" };

/** Problema no que foi digitado, antes de ir ao servidor. */
const passwordProblemOf = ({ current, next, confirm }: typeof EMPTY_PASSWORDS) => {
  if (!current || !next) return "Preencha a senha atual e a nova.";
  if (next !== confirm) return "A confirmação não é igual à nova senha.";
  if (next === current) return "A nova senha precisa ser diferente da atual.";
  return undefined;
};

const PasswordSection = () => {
  const [fields, setFields] = useState(EMPTY_PASSWORDS);
  const [problem, setProblem] = useState<string>();
  const change = useChangePassword();
  const field = (key: keyof typeof EMPTY_PASSWORDS, placeholder: string) => (
    <input
      type="password"
      value={fields[key]}
      placeholder={placeholder}
      autoComplete={key === "current" ? "current-password" : "new-password"}
      onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
      className={PASSWORD_INPUT}
    />
  );
  const submit = () => {
    const found = passwordProblemOf(fields);
    setProblem(found);
    if (found) return;
    change.mutate(
      { current: fields.current, next: fields.next },
      { onSuccess: () => setFields(EMPTY_PASSWORDS) },
    );
  };
  const error = problem ?? change.error?.message;

  return (
    <Section icon={<KeyRound className="size-4" />} title="Trocar senha">
      <div className="flex flex-col gap-2">
        {field("current", "Senha atual")}
        {field("next", "Nova senha")}
        {field("confirm", "Repita a nova senha")}
      </div>
      {error ? <p className="mt-2 text-xs text-red-300">{error}</p> : null}
      {change.isSuccess && !error ? (
        <p className="mt-2 text-xs text-emerald-400">Senha trocada. Use a nova no Spark também.</p>
      ) : null}
      <div className="mt-3 flex justify-end">
        <Button onClick={submit} disabled={change.isPending} className="h-9">
          {change.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
          Trocar senha
        </Button>
      </div>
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
        <AccentSection />
        <AwaySection />
        <VacationSection />
        <StartupSection />
        <LinkPreviewSection />
        <NotificationSection />
        <DownloadFolderSection />
        <UpdateSection />
        <SparkImportSection />
        <PasswordSection />
      </div>
    </Dialog>
  );
};
