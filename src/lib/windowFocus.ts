/** A pessoa está olhando a janela? Conversa aberta com a janela atrás de outra NÃO foi lida. */
export const isWindowFocused = () => typeof document === "undefined" || document.hasFocus();
