import { Loader2, QrCode, Send, ShieldCheck, Smartphone } from "lucide-react";
import QRCode from "qrcode";
import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ExternalProvider } from "@core/sidecar/sidecarTypes";
import { Button } from "@components/ui/Button";
import { Field, Input } from "@components/ui/Input";
import { useProviderStore } from "@stores/useProviderStore";
import {
  connectProvider,
  saveTelegramApi,
  telegramLogin,
} from "@features/providers/providerService";

const Card = ({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  children: ReactNode;
}) => (
  <section className="flex flex-1 items-center justify-center bg-[radial-gradient(ellipse_at_center,rgba(255,159,28,0.06),transparent_60%)]">
    <div className="flex w-[min(440px,90%)] animate-pop-in flex-col items-center gap-6 text-center">
      <span className="flex size-20 items-center justify-center rounded-3xl bg-gradient-to-br from-ink-800 to-ink-850 text-ember-400 shadow-xl">
        {icon}
      </span>
      <div>
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-ink-400">{subtitle}</p>
      </div>
      <div className="w-full">{children}</div>
      <p className="flex items-center gap-1.5 text-xs text-ink-500">
        <ShieldCheck className="size-3.5" /> Contatos e conversas ficam só neste computador.
      </p>
    </div>
  </section>
);

const ErrorText = ({ text }: { text?: string }) =>
  text ? (
    <p className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{text}</p>
  ) : null;

/** Formulário de um campo só (telefone, código, senha, credenciais). */
const useSubmit = (run: () => Promise<unknown>) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await run();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
};

export const ConnectingView = ({ provider }: { provider: ExternalProvider }) => (
  <Card
    icon={<Loader2 className="size-9 animate-spin" />}
    title="Conectando"
    subtitle={provider === "whatsapp" ? "Falando com o WhatsApp." : "Falando com o Telegram."}
  >
    {null}
  </Card>
);

export const WhatsAppConnect = () => {
  const { busy, error, submit } = useSubmit(() => connectProvider("whatsapp"));
  return (
    <Card
      icon={<Smartphone className="size-9" />}
      title="Conectar WhatsApp"
      subtitle="Leia o código com o celular, como no WhatsApp Web."
    >
      <form onSubmit={submit}>
        <Button type="submit" disabled={busy} className="h-11 w-full">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <QrCode className="size-4" />}
          Mostrar código
        </Button>
        <ErrorText text={error} />
      </form>
    </Card>
  );
};

export const WhatsAppQr = () => {
  const qr = useProviderStore((s) => s.data.whatsapp.qr);
  const { data: image } = useQuery({
    queryKey: ["whatsapp-qr", qr],
    enabled: !!qr,
    queryFn: () =>
      QRCode.toDataURL(qr ?? "", {
        margin: 1,
        width: 280,
        color: { dark: "#121010", light: "#ffffff" },
      }),
  });
  return (
    <Card
      icon={<QrCode className="size-9" />}
      title="Leia o código"
      subtitle="No celular: WhatsApp, Aparelhos conectados, Conectar um aparelho."
    >
      <div className="mx-auto flex size-[300px] items-center justify-center rounded-3xl bg-white p-2.5 shadow-2xl">
        {image ? (
          <img src={image} alt="Código para conectar o WhatsApp" className="size-full" />
        ) : (
          <Loader2 className="size-8 animate-spin text-ink-700" />
        )}
      </div>
      <p className="mt-3 text-xs text-ink-500">O código muda sozinho a cada poucos segundos.</p>
    </Card>
  );
};

const TelegramApiForm = ({ onSaved }: { onSaved: () => void }) => {
  const [apiId, setApiId] = useState("");
  const [apiHash, setApiHash] = useState("");
  const { busy, error, submit } = useSubmit(async () => {
    await saveTelegramApi({ apiId: apiId.trim(), apiHash: apiHash.trim() });
    onSaved();
  });
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 text-left">
      <p className="text-sm text-ink-400">
        Crie um aplicativo em <span className="text-ink-200">my.telegram.org</span>, em API
        development tools, e cole aqui o api_id e o api_hash.
      </p>
      <Field label="api_id">
        <Input
          required
          inputMode="numeric"
          value={apiId}
          onChange={(e) => setApiId(e.target.value)}
        />
      </Field>
      <Field label="api_hash">
        <Input required value={apiHash} onChange={(e) => setApiHash(e.target.value)} />
      </Field>
      <Button type="submit" disabled={busy} className="h-11">
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        Salvar
      </Button>
      <ErrorText text={error} />
    </form>
  );
};

const SingleFieldForm = ({
  field,
  label,
  type = "text",
  action,
  placeholder,
}: {
  field: string;
  label: string;
  type?: string;
  action: (value: string) => Promise<unknown>;
  placeholder?: string;
}) => {
  // Guardado na store: se a tela redesenhar no meio do login, o que foi digitado continua.
  const value = useProviderStore((s) => s.loginDraft[field] ?? "");
  const setDraft = useProviderStore((s) => s.setLoginDraft);
  const setValue = (next: string) => setDraft(field, next);
  const { busy, error, submit } = useSubmit(() => action(value.trim()));
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 text-left">
      <Field label={label}>
        <Input
          autoFocus
          required
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
        />
      </Field>
      <Button type="submit" disabled={busy} className="h-11">
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        Continuar
      </Button>
      <ErrorText text={error} />
    </form>
  );
};

type TelegramStep = "api" | "phone" | "connect";

/** Sem credenciais: pede o api_id/hash. Sem sessão salva: pede o telefone. Senão: só conectar. */
const telegramStep = ({
  editingApi,
  needsLogin,
}: {
  editingApi: boolean;
  needsLogin: boolean;
}): TelegramStep => {
  if (editingApi) return "api";
  if (needsLogin) return "phone";
  return "connect";
};

export const TelegramConnect = ({ hasApi }: { hasApi: boolean }) => {
  const needsLogin = useProviderStore((s) => s.error.telegram === "auth_required");
  const [editingApi, setEditingApi] = useState(!hasApi);
  const tryConnect = useSubmit(() => connectProvider("telegram"));

  const STEPS: Record<TelegramStep, () => ReactNode> = {
    api: () => <TelegramApiForm onSaved={() => setEditingApi(false)} />,
    phone: () => (
      <SingleFieldForm
        field="telegram-phone"
        label="Seu número com DDI e DDD"
        placeholder="+55 67 99999-9999"
        action={telegramLogin.phone}
      />
    ),
    connect: () => (
      <form onSubmit={tryConnect.submit}>
        <Button type="submit" disabled={tryConnect.busy} className="h-11 w-full">
          {tryConnect.busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Send className="size-4" />
          )}
          Conectar
        </Button>
      </form>
    ),
  };
  const body = STEPS[telegramStep({ editingApi, needsLogin })]();

  return (
    <Card
      icon={<Send className="size-9" />}
      title="Conectar Telegram"
      subtitle="Entre com o seu número. O Telegram manda um código para o app no celular."
    >
      {body}
      {hasApi && !editingApi ? (
        <button
          onClick={() => setEditingApi(true)}
          className="mt-4 text-xs text-ink-500 hover:text-ink-300"
        >
          Trocar api_id e api_hash
        </button>
      ) : null}
    </Card>
  );
};

export const TelegramCode = () => (
  <Card
    icon={<Send className="size-9" />}
    title="Código do Telegram"
    subtitle="Digite o código que chegou no app do Telegram."
  >
    <SingleFieldForm field="telegram-code" label="Código" type="text" action={telegramLogin.code} />
  </Card>
);

export const TelegramPassword = () => (
  <Card
    icon={<ShieldCheck className="size-9" />}
    title="Senha do Telegram"
    subtitle="Sua conta tem verificação em duas etapas."
  >
    <SingleFieldForm
      field="telegram-password"
      label="Senha"
      type="password"
      action={telegramLogin.password}
    />
  </Card>
);
