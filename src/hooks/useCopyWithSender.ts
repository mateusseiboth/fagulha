/**
 * Copiar uma seleção que passa por mais de uma mensagem leva quem mandou e quando, em cada linha,
 * como no WhatsApp Web. Dentro de uma mensagem só, o trecho é copiado como está.
 *
 * Cada mensagem na tela marca o próprio id com `copyIdProps`; `resolve` transforma o id no que vai
 * para a área de transferência (mensagem inteira, já decifrada).
 */
import { useCallback, type ClipboardEvent } from "react";
import { formatCopiedMessages, type CopiedMessage } from "@core/chat/copiedMessages";

const COPY_ATTRIBUTE = "data-copy-id";

export const copyIdProps = (id: string) => ({ [COPY_ATTRIBUTE]: id });

const findTouchedIds = (container: HTMLElement, selection: Selection) =>
  [...container.querySelectorAll<HTMLElement>(`[${COPY_ATTRIBUTE}]`)]
    .filter((el) => selection.containsNode(el, true))
    .map((el) => el.getAttribute(COPY_ATTRIBUTE) ?? "");

const isCopied = (message: CopiedMessage | undefined): message is CopiedMessage => !!message;

export const useCopyWithSender = (resolve: (id: string) => CopiedMessage | undefined) =>
  useCallback(
    (event: ClipboardEvent<HTMLElement>) => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) return;
      const ids = findTouchedIds(event.currentTarget, selection);
      if (ids.length < 2) return;
      event.clipboardData.setData(
        "text/plain",
        formatCopiedMessages(ids.map(resolve).filter(isCopied)),
      );
      event.preventDefault();
    },
    [resolve],
  );
