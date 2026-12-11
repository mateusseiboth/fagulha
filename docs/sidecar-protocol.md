# Fagulha: protocolo do sidecar (WhatsApp e Telegram)

O sidecar é um binário Go (`sidecar/`) que o Tauri sobe junto com o app. Ele fala com a UI por
**JSON Lines no stdin/stdout**: uma mensagem JSON por linha, UTF-8. O stderr é só log.

WhatsApp e Telegram são **100% separados do XMPP e entre si**: cada provider tem a própria pasta
de dados, o próprio SQLite, os próprios contatos. Nada é compartilhado. Um provider desligado não
abre conexão nem arquivo.

## Linha de comando

```
fagulha-sidecar --data-dir <pasta> [--whatsapp] [--telegram]
```

- `--data-dir`: raiz dos dados locais. WhatsApp usa `<pasta>/whatsapp/`, Telegram usa
  `<pasta>/telegram/`.
- `--whatsapp` / `--telegram`: liga cada provider. Sem a flag, o provider responde
  `provider_disabled` a qualquer método.
- Telegram lê `TELEGRAM_API_ID` e `TELEGRAM_API_HASH` do ambiente (cada usuário gera os seus em
  my.telegram.org).

## Envelope

Requisição (UI → sidecar):

```json
{ "id": "a1b2", "method": "whatsapp.messages.send", "params": { "chatId": "...", "text": "oi" } }
```

Resposta (sidecar → UI), sempre com o mesmo `id`:

```json
{ "id": "a1b2", "result": { } }
{ "id": "a1b2", "error": { "code": "not_connected", "message": "WhatsApp desconectado." } }
```

Evento (sidecar → UI, sem `id`):

```json
{ "event": "whatsapp.message", "data": {} }
```

Códigos de erro: `invalid_request`, `unknown_method`, `provider_disabled`, `not_connected`,
`not_found`, `auth_required`, `internal`. O `message` é texto de tela, em português.

## Métodos

`<p>` é `whatsapp` ou `telegram`.

| Método                    | Params                         | Result                             |
| ------------------------- | ------------------------------ | ---------------------------------- |
| `<p>.status`              | —                              | `ProviderStatus`                   |
| `<p>.connect`             | —                              | `ProviderStatus`                   |
| `<p>.logout`              | —                              | `ProviderStatus`                   |
| `<p>.chats.list`          | —                              | `Chat[]` (mais recente primeiro)   |
| `<p>.messages.list`       | `{ chatId, before?, limit? }`  | `Message[]` (mais antiga primeiro) |
| `<p>.messages.send`       | `{ chatId, text, replyToId? }` | `Message`                          |
| `<p>.messages.markRead`   | `{ chatId, messageId }`        | `{}`                               |
| `telegram.login.phone`    | `{ phone }`                    | `ProviderStatus`                   |
| `telegram.login.code`     | `{ code }`                     | `ProviderStatus`                   |
| `telegram.login.password` | `{ password }`                 | `ProviderStatus`                   |

`before` é o `id` da mensagem mais antiga já carregada (paginação para trás). `limit` padrão 50.

## Eventos

| Evento        | Data                                                |
| ------------- | --------------------------------------------------- |
| `<p>.status`  | `ProviderStatus`                                    |
| `<p>.message` | `Message` (nova ou recebida em outro aparelho)      |
| `<p>.chat`    | `Chat` (mudou título, não lidas, última mensagem)   |
| `whatsapp.qr` | `{ code }`: texto do QR de pareamento, a UI desenha |

## Tipos

```ts
type ProviderState =
  | "disconnected"
  | "connecting"
  | "pairing" // WhatsApp esperando QR
  | "code_required" // Telegram esperando código
  | "password_required" // Telegram com 2FA
  | "connected";

interface ProviderStatus {
  state: ProviderState;
  account?: { id: string; name: string };
}

interface Chat {
  id: string;
  title: string;
  kind: "direct" | "group" | "channel";
  unread: number;
  lastMessage?: Message;
}

interface Message {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  fromMe: boolean;
  timestamp: number; // epoch em milissegundos
  text?: string;
  replyTo?: { id: string; text?: string };
  media?: {
    kind: "image" | "sticker" | "audio" | "video" | "document";
    mime: string;
    fileName?: string;
  };
}
```

Campo opcional ausente é omitido do JSON, nunca `null`.
