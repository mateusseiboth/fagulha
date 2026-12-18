/**
 * O que a notificação de mensagem mostra. Por padrão só quem enviou (decisão do dono: o toast
 * aparece para quem estiver olhando a tela); o texto da mensagem é opção em Configurações.
 */
export type DesktopOs = "windows" | "linux";

export interface MessageNotification {
  sender: string;
  preview: string;
}

export const desktopOsOf = (userAgent: string): DesktopOs =>
  userAgent.includes("Windows") ? "windows" : "linux";

export const notificationTextOf = (
  showText: boolean,
  { sender, preview }: MessageNotification,
) => ({
  title: sender,
  body: showText ? preview : "",
});
