/**
 * Limita quantas vezes o progresso vai para a tela. O IBB avança a cada bloco de 4 KB: sem isso
 * são centenas de renderizações por segundo, e a barra animada nunca alcança o valor real.
 */
export const createProgressThrottle = ({
  total,
  intervalMs = 100,
  now = Date.now,
  publish,
}: {
  total: number;
  intervalMs?: number;
  now?: () => number;
  publish: (value: number) => void;
}) => {
  let last = Number.NEGATIVE_INFINITY;
  return (value: number) => {
    const done = value >= total;
    if (!done && now() - last < intervalMs) return;
    last = now();
    publish(value);
  };
};
