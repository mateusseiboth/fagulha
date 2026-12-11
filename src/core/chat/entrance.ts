/**
 * Quem ganha a animação de entrada: só a mensagem que acabou de chegar, uma vez. A lista virtual
 * monta balões ao rolar e ao receber histórico; animar cada montagem fazia a conversa toda piscar.
 */
export const ENTRANCE_FRESH_MS = 3000;

interface Arrival {
  id: string;
  timestamp: number;
}

export const createEntrance = (now: () => number = Date.now) => {
  const claimed = new Map<string, number>();

  const dropExpired = (limit: number) =>
    [...claimed].filter(([, at]) => at < limit).forEach(([id]) => claimed.delete(id));

  const claim = ({ id, timestamp }: Arrival) => {
    const limit = now() - ENTRANCE_FRESH_MS;
    if (timestamp < limit || claimed.has(id)) return false;
    dropExpired(limit);
    claimed.set(id, timestamp);
    return true;
  };

  return Object.assign(claim, { size: () => claimed.size });
};

export const claimEntrance = createEntrance();
