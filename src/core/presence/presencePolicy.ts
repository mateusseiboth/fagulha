/**
 * Presença que o Fagulha publica: a escolha manual do usuário, rebaixada para "ausente" quando o
 * PC fica ocioso. A ociosidade vem do sistema (lado Rust do Tauri), então vale com a janela
 * minimizada. Só o "disponível" é rebaixado: ocupado/ausente escolhidos à mão ficam como estão.
 */
export const AUTO_AWAY_AFTER_SECONDS = 120;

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

const AUTO_AWAY_SHOWS = new Set<PresenceShow>(["online", "chat"]);

const withStatus = (status?: string) => (status ? { status } : {});

export const resolvePresence = ({
  manual,
  idleSeconds,
  now,
}: {
  manual: ManualPresence;
  idleSeconds: number;
  now: number;
}): ResolvedPresence => {
  const isIdle = idleSeconds >= AUTO_AWAY_AFTER_SECONDS;
  if (!isIdle || !AUTO_AWAY_SHOWS.has(manual.show))
    return { show: manual.show, ...withStatus(manual.status), auto: false };

  return {
    show: "away",
    ...withStatus(manual.status),
    auto: true,
    idleSince: new Date(now - idleSeconds * 1000).toISOString(),
  };
};
