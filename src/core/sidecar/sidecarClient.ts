/**
 * Cliente do sidecar Go (WhatsApp e Telegram): JSON Lines no stdin/stdout. Cada pedido leva um
 * id e a resposta volta com o mesmo id; linha sem id é evento. O stdout pode chegar picado ou
 * com várias linhas juntas, então o cliente monta as linhas antes de ler.
 */
export interface SidecarTransport {
  write(line: string): Promise<void>;
  onOutput(callback: (chunk: string) => void): void;
}

export class SidecarError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = new.target.name;
  }
}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type EventHandler = (event: string, data: unknown) => void;

interface Line {
  id?: string;
  result?: unknown;
  error?: { code: string; message: string };
  event?: string;
  data?: unknown;
}

const parseLine = (text: string): Line | undefined => {
  try {
    return JSON.parse(text) as Line;
  } catch {
    return undefined;
  }
};

export const createSidecarClient = (
  transport: SidecarTransport,
  { newId = () => crypto.randomUUID() }: { newId?: () => string } = {},
) => {
  const pending = new Map<string, Pending>();
  const handlers = new Set<EventHandler>();
  let buffer = "";

  const settle = (line: Line) => {
    const waiting = line.id ? pending.get(line.id) : undefined;
    if (!waiting || !line.id) return;
    pending.delete(line.id);
    if (line.error) return waiting.reject(new SidecarError(line.error.code, line.error.message));
    waiting.resolve(line.result);
  };

  const dispatch = (text: string) => {
    const line = parseLine(text);
    if (!line) return;
    if (line.event) return handlers.forEach((h) => h(line.event!, line.data));
    settle(line);
  };

  transport.onOutput((chunk) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.filter((l) => l.trim()).forEach(dispatch);
  });

  const request = <T = unknown>(method: string, params?: Record<string, unknown>) =>
    new Promise<T>((resolve, reject) => {
      const id = newId();
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      transport
        .write(`${JSON.stringify({ id, method, ...(params ? { params } : {}) })}\n`)
        .catch((error: Error) => {
          pending.delete(id);
          reject(error);
        });
    });

  const onEvent = (handler: EventHandler) => {
    handlers.add(handler);
    return () => void handlers.delete(handler);
  };

  /** O processo caiu: ninguém fica esperando resposta para sempre. */
  const failAll = (message: string) => {
    pending.forEach((p) => p.reject(new SidecarError("internal", message)));
    pending.clear();
  };

  return { request, onEvent, failAll };
};

export type SidecarClient = ReturnType<typeof createSidecarClient>;
