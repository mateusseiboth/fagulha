/**
 * Envio por IBB: abre a sessão, manda os blocos em ordem (cada um espera o "ok" do outro lado,
 * é o controle de fluxo do protocolo) e fecha. Erro no meio fecha a sessão e propaga.
 */
import type { Element } from "@xmpp/xml";
import { buildIbbClose, buildIbbData, buildIbbOpen } from "@core/xmpp/stanzas/fileTransfer";

/** O mesmo do Dino custom. O XEP-0047 manda ficar em até 65535; 4096 passa em qualquer cliente. */
export const IBB_BLOCK_SIZE = 4096;
const SEQ_WRAP = 65536;

export interface IbbTransport {
  request(element: Element): Promise<Element>;
}

export const sendViaIbb = async (
  transport: IbbTransport,
  {
    to,
    sid,
    bytes,
    blockSize = IBB_BLOCK_SIZE,
    onProgress,
  }: {
    to: string;
    sid: string;
    bytes: Uint8Array;
    blockSize?: number;
    onProgress?: (sent: number) => void;
  },
) => {
  await transport.request(buildIbbOpen({ to, sid, blockSize }));
  try {
    for (
      let offset = 0, seq = 0;
      offset < bytes.length;
      offset += blockSize, seq = (seq + 1) % SEQ_WRAP
    ) {
      const data = bytes.subarray(offset, offset + blockSize);
      await transport.request(buildIbbData({ to, sid, seq, data }));
      onProgress?.(offset + data.length);
    }
  } finally {
    await transport.request(buildIbbClose({ to, sid })).catch(() => undefined);
  }
};
