/**
 * Presença que o Fagulha publica: a escolha manual do usuário, rebaixada para "ausente" quando o
 * PC fica ocioso. A ociosidade vem do sistema (lado Rust do Tauri), então vale com a janela
 * minimizada. Só o "disponível" é rebaixado: ocupado/ausente escolhidos à mão ficam como estão.
 */
export const AUTO_AWAY_AFTER_SECONDS = 120;

/** Escolhas da tela de configurações. `0` desliga o ausente automático. */
export const AUTO_AWAY_OPTIONS = [
  { seconds: 60, label: "1 minuto" },
  { seconds: 120, label: "2 minutos" },
  { seconds: 300, label: "5 minutos" },
  { seconds: 600, label: "10 minutos" },
  { seconds: 900, label: "15 minutos" },
  { seconds: 1800, label: "30 minutos" },
  { seconds: 0, label: "Nunca" },
] as const;

export type PresenceShow = "online" | "chat" | "away" | "xa" | "dnd";

export interface ManualPresence {
  show: PresenceShow;
  status?: string;
}

export interface ResolvedPresence extends ManualPresence {
  /** `true` quando o ausente foi o automático. A UI mostra "ausente (automático)". */
  auto: boolean;
  /** XEP-0319: instante em que o usuário parou de mexer no PC. */
  idleSince?: string;
}

/** Presenças de quem está no PC e livre: só elas caem para ausente e só elas aparecem online fora do XMPP. */
const AVAILABLE_SHOWS = new Set<PresenceShow>(["online", "chat"]);

/** WhatsApp e Telegram só conhecem online ou não: ausente e ocupado escondem o online. */
export const isAvailableOnProviders = (presence: ResolvedPresence) =>
  AVAILABLE_SHOWS.has(presence.show);

/**
 * Como o WhatsApp Web: online numa rede só com a tela dela aberta e a janela do Fagulha em foco.
 * Estar no chat da empresa (ou com a janela atrás de outra) não mostra online lá.
 */
export const isOnlineOnProvider = (presence: ResolvedPresence, onScreen: boolean) =>
  onScreen && isAvailableOnProviders(presence);

const withStatus = (status?: string) => (status ? { status } : {});

export const resolvePresence = ({
  manual,
  idleSeconds,
  now,
  awayAfterSeconds = AUTO_AWAY_AFTER_SECONDS,
}: {
  manual: ManualPresence;
  idleSeconds: number;
  now: number;
  /** Configurável; `0` nunca marca ausente sozinho. */
  awayAfterSeconds?: number;
}): ResolvedPresence => {
  const isIdle = awayAfterSeconds > 0 && idleSeconds >= awayAfterSeconds;
  if (!isIdle || !AVAILABLE_SHOWS.has(manual.show))
    return { show: manual.show, ...withStatus(manual.status), auto: false };

  return {
    show: "away",
    ...withStatus(manual.status),
    auto: true,
    idleSince: new Date(now - idleSeconds * 1000).toISOString(),
  };
};
