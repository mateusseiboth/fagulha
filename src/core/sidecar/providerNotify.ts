/**
 * Mensagem do WhatsApp/Telegram vira notificação? Silenciada e arquivada seguem a conta (como o app
 * oficial); com os botões escondidos (Ctrl+B) o serviço fica quieto.
 */
export const shouldNotifyProviderMessage = ({
  fromMe,
  muted,
  archived,
  externalVisible,
  onScreen,
}: {
  fromMe: boolean;
  muted: boolean;
  archived: boolean;
  externalVisible: boolean;
  onScreen: boolean;
}) => !fromMe && !muted && !archived && externalVisible && !onScreen;
