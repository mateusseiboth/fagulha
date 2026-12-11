/**
 * O que a notificação de mensagem mostra em cada sistema. No Windows só quem enviou (decisão do
 * dono: o toast aparece para quem estiver olhando a tela); no Linux também a prévia.
 */
export type DesktopOs = "windows" | "linux";

export interface MessageNotification {
  sender: string;
  preview: string;
}

export const desktopOsOf = (userAgent: string): DesktopOs =>
  userAgent.includes("Windows") ? "windows" : "linux";

const TEXT_BY_OS: Record<DesktopOs, (m: MessageNotification) => { title: string; body: string }> = {
  windows: ({ sender }) => ({ title: sender, body: "" }),
  linux: ({ sender, preview }) => ({ title: sender, body: preview }),
};

export const notificationTextOf = (os: DesktopOs, message: MessageNotification) =>
  TEXT_BY_OS[os](message);
