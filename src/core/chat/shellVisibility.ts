/**
 * Tela principal ou login. Depois de entrar uma vez (`me` conhecido), queda e reconexão ficam na
 * tela principal com o aviso na lateral: voltar ao login desmontava tudo e a janela piscava.
 */
const SHELL_ALWAYS = new Set(["online", "reconnecting"]);

export const shouldShowShell = ({ status, me }: { status: string; me?: string }) =>
  SHELL_ALWAYS.has(status) || (status === "connecting" && !!me);
