import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import { Logo } from "@components/ui/Logo";
import { shouldShowShell } from "@core/chat/shellVisibility";
import { useAccountStore } from "@stores/useAccountStore";
import { LoginScreen } from "@features/auth/LoginScreen";
import { useAutoLogin } from "@features/auth/useXmppLogin";
import { AppShell } from "@features/shell/AppShell";

const Splash = () => (
  <div className="flex h-full flex-col items-center justify-center gap-4">
    <Logo className="size-20 animate-pulse" />
    <Loader2 className="size-5 animate-spin text-ink-500" />
  </div>
);

export const App = () => {
  const status = useAccountStore((s) => s.status);
  const me = useAccountStore((s) => s.me);
  const autoLogin = useAutoLogin();
  const { mutate } = autoLogin;

  useEffect(() => mutate(), [mutate]);

  if (autoLogin.isPending) return <Splash />;
  if (shouldShowShell({ status, ...(me ? { me } : {}) })) return <AppShell />;
  return <LoginScreen />;
};
