/** Só nome de arquivo simples, na pasta servida: nada de barra, `..` ou arquivo oculto. */
const SAFE_FILE_NAME = /^[\p{L}\p{N}_-][\p{L}\p{N} ._-]*$/u;

export const isSafeFileName = (name: string) => SAFE_FILE_NAME.test(name) && !name.includes("..");
