/**
 * Velocidade e tempo restante. Média dos últimos segundos: a primeira leitura e os solavancos do
 * IBB não fazem o número pular.
 */
import { formatBytes } from "@core/transfer/transferPolicy";

export interface TransferRate {
  bytesPerSecond: number;
  etaSeconds?: number;
}

export const createRateMeter = ({
  total,
  windowMs = 3000,
  now = Date.now,
}: {
  total: number;
  windowMs?: number;
  now?: () => number;
}) => {
  const samples: Array<{ at: number; bytes: number }> = [];
  return (bytes: number): TransferRate => {
    const at = now();
    samples.push({ at, bytes });
    while (samples.length > 2 && at - (samples[1]?.at ?? at) >= windowMs) samples.shift();
    const first = samples[0] ?? { at, bytes };
    const elapsed = (at - first.at) / 1000;
    if (elapsed <= 0) return { bytesPerSecond: 0 };
    const bytesPerSecond = Math.max(bytes - first.bytes, 0) / elapsed;
    if (bytesPerSecond <= 0) return { bytesPerSecond: 0 };
    return { bytesPerSecond, etaSeconds: Math.ceil(Math.max(total - bytes, 0) / bytesPerSecond) };
  };
};

export const formatSpeed = (bytesPerSecond: number) => `${formatBytes(bytesPerSecond)}/s`;

const DURATION_PARTS: ReadonlyArray<readonly [number, string]> = [
  [3600, "h"],
  [60, "min"],
  [1, "s"],
];

/** "5 s", "2 min 5 s", "3 h 2 min": as duas maiores unidades bastam. */
export const formatEta = (seconds: number) => {
  const parts = DURATION_PARTS.reduce<{ rest: number; out: string[] }>(
    ({ rest, out }, [size, unit]) => {
      const amount = Math.floor(rest / size);
      return { rest: rest - amount * size, out: amount > 0 ? [...out, `${amount} ${unit}`] : out };
    },
    { rest: Math.max(Math.round(seconds), 0), out: [] },
  ).out;
  return parts.slice(0, 2).join(" ") || "0 s";
};
