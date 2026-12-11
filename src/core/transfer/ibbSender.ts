/**
 * Envio por IBB: abre a sessão, manda os blocos em ordem (cada um espera o "ok" do outro lado,
 * é o controle de fluxo do protocolo) e fecha. Erro no meio fecha a sessão e propaga.
 *
 * O arquivo é lido aos pedaços (`source`), vários blocos por leitura: nunca inteiro na memória.
 */
import type { Element } from "@xmpp/xml";
import { TransferCancelledError } from "@core/transfer/transferErrors";
import type { FileSource } from "@core/transfer/transferNative";
import { buildIbbClose, buildIbbData, buildIbbOpen } from "@core/xmpp/stanzas/fileTransfer";

/** O mesmo do Dino custom. O XEP-0047 manda ficar em até 65535; 4096 passa em qualquer cliente. */
export const IBB_BLOCK_SIZE = 4096;
const SEQ_WRAP = 65536;
/** 64 blocos de 4 KB = 256 KB por leitura no Rust. */
const BLOCKS_PER_READ = 64;

export interface IbbTransport {
  request(element: Element): Promise<Element>;
}

export { TransferCancelledError };

const memorySource = (bytes: Uint8Array): FileSource => ({
  size: bytes.length,
  read: async (offset, length) => bytes.subarray(offset, offset + length),
});

export const sendViaIbb = async (
  transport: IbbTransport,
  {
    to,
    sid,
    bytes,
    source = memorySource(bytes ?? new Uint8Array()),
    blockSize = IBB_BLOCK_SIZE,
    blocksPerRead = BLOCKS_PER_READ,
    onProgress,
    signal,
  }: {
    to: string;
    sid: string;
    bytes?: Uint8Array;
    source?: FileSource;
    blockSize?: number;
    blocksPerRead?: number;
    onProgress?: (sent: number) => void;
    signal?: AbortSignal;
  },
) => {
  await transport.request(buildIbbOpen({ to, sid, blockSize }));
  const windowSize = blockSize * blocksPerRead;
  let seq = 0;
  try {
    for (let offset = 0; offset < source.size; offset += windowSize) {
      const window = await source.read(offset, Math.min(windowSize, source.size - offset));
      for (let start = 0; start < window.length; start += blockSize) {
        if (signal?.aborted) throw new TransferCancelledError();
        const data = window.subarray(start, start + blockSize);
        await transport.request(buildIbbData({ to, sid, seq, data }));
        seq = (seq + 1) % SEQ_WRAP;
        onProgress?.(offset + start + data.length);
      }
    }
  } finally {
    await transport.request(buildIbbClose({ to, sid })).catch(() => undefined);
  }
};
