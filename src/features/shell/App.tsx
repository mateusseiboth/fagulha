import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import { Logo } from "@components/ui/Logo";
import { useAccountStore, type ConnectionStatus } from "@stores/useAccountStore";
import { LoginScreen } from "@features/auth/LoginScreen";
import { useAutoLogin } from "@features/auth/useXmppLogin";
import { AppShell } from "@features/shell/AppShell";

const Splash = () => (
  <div className="flex h-full flex-col items-center justify-center gap-4">
    <Logo className="size-20 animate-pulse" />
    <Loader2 className="size-5 animate-spin text-ink-500" />
  </div>
);

/** Depois do primeiro login a casca fica de pé: queda de rede mostra "reconectando", não a tela de login. */
const SHELL_STATUSES = new Set<ConnectionStatus>(["online", "reconnecting"]);

export const App = () => {
  const status = useAccountStore((s) => s.status);
  const autoLogin = useAutoLogin();
  const { mutate } = autoLogin;

  useEffect(() => mutate(), [mutate]);

  if (autoLogin.isPending) return <Splash />;
  if (SHELL_STATUSES.has(status)) return <AppShell />;
  return <LoginScreen />;
};
