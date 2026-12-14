/** Login, login automático (senha do cofre do sistema) e saída. */
import { useMutation } from "@tanstack/react-query";
import { platform } from "@lib/platform";
import { normalizeServiceAddress } from "@core/xmpp/serviceAddress";
import { useAccountStore, type SavedAccount } from "@stores/useAccountStore";
import { useChatStore } from "@stores/useChatStore";
import { changeXmppPassword, connectXmpp, disconnectXmpp } from "@features/xmpp/xmppRuntime";

const accountKey = (a: SavedAccount) => `${a.username}@${a.domain}`;

const buildResource = () => `fagulha-${crypto.randomUUID().slice(0, 6)}`;

const requireServiceAddress = (account: SavedAccount): SavedAccount => {
  const service = normalizeServiceAddress(account.service);
  if (!service)
    throw new Error("Endereço do servidor inválido. Exemplo: wss://chat.empresa.com.br/ws/");
  return { ...account, service };
};

const connect = (account: SavedAccount, password: string) =>
  connectXmpp({
    service: account.service,
    domain: account.domain,
    username: account.username,
    password,
    resource: buildResource(),
    nick: account.nick || account.username,
  });

export const useXmppLogin = () =>
  useMutation({
    mutationFn: async ({
      account: typed,
      password,
    }: {
      account: SavedAccount;
      password: string;
    }) => {
      const account = requireServiceAddress(typed);
      await connect(account, password);
      useAccountStore.getState().setSaved(account);
      if (account.remember) await platform.savePassword(accountKey(account), password);
    },
  });

export const useAutoLogin = () =>
  useMutation({
    mutationFn: async () => {
      const saved = useAccountStore.getState().saved;
      if (!saved.username || !saved.remember) return false;
      const password = await platform.loadPassword(accountKey(saved));
      if (!password) return false;
      await connect(saved, password);
      return true;
    },
  });

export const useLogout = () =>
  useMutation({
    mutationFn: async ({ forget }: { forget: boolean }) => {
      const saved = useAccountStore.getState().saved;
      await disconnectXmpp();
      useChatStore.getState().reset();
      useAccountStore.getState().setMe(undefined);
      if (forget) await platform.deletePassword(accountKey(saved));
    },
  });

/** Troca a senha no servidor e no cofre do sistema (o login automático continua funcionando). */
export const useChangePassword = () =>
  useMutation({
    mutationFn: async ({ current, next }: { current: string; next: string }) => {
      await changeXmppPassword({ current, next });
      const saved = useAccountStore.getState().saved;
      if (saved.remember) await platform.savePassword(accountKey(saved), next);
    },
  });
