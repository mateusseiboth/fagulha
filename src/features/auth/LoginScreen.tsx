import { Loader2, LockKeyhole } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@components/ui/Button";
import { Field, Input } from "@components/ui/Input";
import { Logo } from "@components/ui/Logo";
import { useAccountStore, type SavedAccount } from "@stores/useAccountStore";
import { useXmppLogin } from "@features/auth/useXmppLogin";

export const LoginScreen = () => {
  const saved = useAccountStore((s) => s.saved);
  const storeError = useAccountStore((s) => s.error);
  const [account, setAccount] = useState<SavedAccount>(saved);
  const [password, setPassword] = useState("");
  const [showServer, setShowServer] = useState(false);
  const login = useXmppLogin();

  const update = (patch: Partial<SavedAccount>) => setAccount((a) => ({ ...a, ...patch }));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate({ account, password });
  };

  const error = login.error ? (login.error.message ?? storeError) : undefined;

  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-ink-950">
      <div className="pointer-events-none absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-brand-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -right-32 -bottom-48 size-[520px] rounded-full bg-ember-500/10 blur-3xl" />

      <form
        onSubmit={onSubmit}
        className="relative z-10 flex w-[min(420px,92vw)] animate-pop-in flex-col gap-5 rounded-3xl border border-ink-750 bg-ink-900/80 p-8 shadow-2xl shadow-black/40 backdrop-blur-xl"
      >
        <div className="flex flex-col items-center gap-3 pb-2">
          <Logo className="size-20 drop-shadow-[0_8px_24px_rgba(255,90,10,0.35)]" />
          <div className="text-center">
            <h1 className="text-2xl font-semibold tracking-tight">Fagulha</h1>
            <p className="text-sm text-ink-400">Entre com seu usuário do chat da empresa.</p>
          </div>
        </div>

        <Field label="Usuário">
          <Input
            autoFocus
            required
            value={account.username}
            onChange={(e) => update({ username: e.target.value.trim() })}
            placeholder="seu.usuario"
            autoComplete="username"
          />
        </Field>
        <Field label="Senha">
          <Input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </Field>
        <Field label="Apelido nas salas" hint="Como você aparece nos grupos.">
          <Input
            value={account.nick}
            onChange={(e) => update({ nick: e.target.value })}
            placeholder={account.username || "Seu nome"}
          />
        </Field>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-300">
          <input
            type="checkbox"
            className="size-4 accent-brand-500"
            checked={account.remember}
            onChange={(e) => update({ remember: e.target.checked })}
          />
          Entrar automaticamente neste computador
        </label>

        <button
          type="button"
          onClick={() => setShowServer((v) => !v)}
          className="self-start text-xs text-ink-500 hover:text-ink-300"
        >
          {showServer ? "Ocultar servidor" : "Servidor"}
        </button>
        {showServer ? (
          <div className="flex flex-col gap-4 rounded-2xl border border-ink-750 bg-ink-850/60 p-4">
            <Field
              label="Endereço do servidor"
              hint="Fora da empresa, use o endereço wss:// passado pelo suporte."
            >
              <Input
                value={account.service}
                onChange={(e) => update({ service: e.target.value.trim() })}
              />
            </Field>
            <Field label="Domínio">
              <Input
                value={account.domain}
                onChange={(e) => update({ domain: e.target.value.trim() })}
              />
            </Field>
          </div>
        ) : null}

        {error ? (
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        ) : null}

        <Button type="submit" disabled={login.isPending} className="h-11">
          {login.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <LockKeyhole className="size-4" />
          )}
          {login.isPending ? "Conectando" : "Entrar"}
        </Button>
      </form>
    </div>
  );
};
