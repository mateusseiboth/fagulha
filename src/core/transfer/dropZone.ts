/**
 * Zona onde um arquivo foi solto (`data-drop-zone` no elemento). Quem escuta sem zona é a
 * conversa e fica com o que caiu fora de qualquer zona.
 */
export const DROP_ZONE_ATTRIBUTE = "data-drop-zone";

export const acceptsDrop = (handlerZone: string | undefined, dropZone: string | undefined) =>
  handlerZone === dropZone;
