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

## Extensão 2: nomes, fotos, mídia e envio de arquivo

Vale para `whatsapp` e `telegram`.

### Tipos estendidos

```ts
interface Chat {
  // ...campos anteriores
  /** Nunca vazio: nome do contato/grupo, senão o nome do perfil, senão o número formatado. */
  title: string;
  /** Caminho local da foto já baixada (JPEG), se houver. */
  avatarPath?: string;
}

interface Message {
  // ...campos anteriores
  media?: {
    kind: "image" | "sticker" | "audio" | "voice" | "video" | "document";
    mime: string;
    fileName?: string;
    size?: number; // bytes
    durationSeconds?: number;
    width?: number;
    height?: number;
    /** Miniatura JPEG em base64 que já vem na mensagem (WhatsApp), para mostrar sem baixar. */
    thumbnail?: string;
    /** Caminho local se o arquivo já foi baixado ou se fui eu que enviei. */
    path?: string;
    caption?: string;
  };
}
```

`senderName` em grupo também nunca vem vazio (mesma regra do `title`).

### Métodos novos

| Método                   | Params                                                          | Result                                                                                           |
| ------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `<p>.avatar`             | `{ chatId }`                                                    | `{ path?: string }` baixa a foto do contato/grupo para `<data-dir>/<p>/avatars/` (cache de 24 h) |
| `<p>.media.download`     | `{ chatId, messageId }`                                         | `{ path: string }` grava em `<data-dir>/<p>/media/` e atualiza `media.path` no histórico         |
| `<p>.messages.sendMedia` | `{ chatId, path, kind, mime, fileName?, caption?, replyToId? }` | `Message`                                                                                        |

- `sendMedia` lê o arquivo do `path` (o app passa o caminho original ou um arquivo que ele mesmo gravou).
- `kind: "sticker"`: o sidecar converte para WebP 512x512 (WhatsApp exige) antes de mandar.
- `kind: "voice"`: mensagem de voz (PTT). Se o arquivo não for OGG/Opus, manda como `audio`.
- A mensagem devolvida já vem com `media.path` = o arquivo enviado.

### Evento novo

| Evento     | Data                                            |
| ---------- | ----------------------------------------------- |
| `<p>.chat` | `Chat` (também quando o nome ou a foto mudarem) |

## Extensão 3: presença, digitando, confirmações, reações, apagar, editar, encaminhar

Vale para `whatsapp` e `telegram`.

### Tipos estendidos

```ts
interface Message {
  // ...campos anteriores
  /** Só nas minhas: enviada, entregue ou lida pelo outro lado. */
  status?: "sent" | "delivered" | "read";
  reactions?: Array<{ emoji: string; senderId: string; senderName: string; fromMe: boolean }>;
  edited?: boolean;
  /** Apagada para todos: some o conteúdo, fica o aviso. */
  deleted?: boolean;
  forwarded?: boolean;
}

interface Member {
  id: string;
  name: string;
  admin: boolean;
}
```

### Métodos novos

| Método                   | Params                                                      | Result                                                                     |
| ------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| `<p>.presence.subscribe` | `{ chatId }`                                                | `{}` passa a receber `<p>.presence` daquele contato (WhatsApp exige pedir) |
| `<p>.presence.set`       | `{ available }`                                             | `{}` online só com `true`; vale desconectado e a cada conexão              |
| `<p>.typing.send`        | `{ chatId, state: "composing" \| "recording" \| "paused" }` | `{}`                                                                       |
| `<p>.messages.react`     | `{ chatId, messageId, emoji }`                              | `{}` emoji vazio tira a reação                                             |
| `<p>.messages.delete`    | `{ chatId, messageId, forEveryone }`                        | `{}`                                                                       |
| `<p>.messages.edit`      | `{ chatId, messageId, text }`                               | `Message`                                                                  |
| `<p>.messages.forward`   | `{ fromChatId, messageId, toChatId }`                       | `Message`                                                                  |
| `<p>.chat.members`       | `{ chatId }`                                                | `Member[]`                                                                 |

Ao conectar, o sidecar se anuncia como disponível (sem isso o WhatsApp não manda presença nem
"digitando" dos contatos).

### Eventos novos

| Evento         | Data                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------- |
| `<p>.typing`   | `{ chatId, senderId, senderName, state: "composing" \| "recording" \| "paused" }`             |
| `<p>.presence` | `{ chatId, online: boolean, lastSeen?: number }` (epoch ms)                                   |
| `<p>.message`  | também para mensagem ATUALIZADA (status, reação, edição, apagada): mesmo `id`, a UI substitui |

## Extensão 4: figurinhas da conta (WhatsApp e Telegram)

As figurinhas da PRÓPRIA conta, como no WhatsApp Web e no Telegram Desktop.

```ts
interface StickerItem {
  id: string; // estável: WhatsApp = fileSha256 em hex; Telegram = id do documento
  group: "favorite" | "recent" | "set";
  setTitle?: string; // nome do pacote (Telegram)
  mime: string; // image/webp (estática) ou video/webm / application/x-tgsticker
  animated?: boolean;
  width?: number;
  height?: number;
  path?: string; // já baixada
  thumbnail?: string; // JPEG/WebP base64 pequeno, se houver
}
```

| Método                  | Params                       | Result                                                       |
| ----------------------- | ---------------------------- | ------------------------------------------------------------ |
| `<p>.stickers.list`     | —                            | `StickerItem[]` (favoritas, depois recentes, depois pacotes) |
| `<p>.stickers.download` | `{ id }`                     | `{ path }` em `<data-dir>/<p>/stickers/`                     |
| `<p>.stickers.send`     | `{ chatId, id, replyToId? }` | `Message`                                                    |

- **WhatsApp**: favoritas pela sincronização de estado do app (`StickerAction` com `isFavorite`, coleção
  sincronizada ao conectar); recentes = figurinhas que eu mandei ou recebi (histórico local, mais
  recentes primeiro, sem repetir pelo `fileSha256`). Enviar reaproveita a mídia já existente no
  servidor (url/directPath/mediaKey guardados), sem novo upload.
- **Telegram**: `messages.getFavedStickers`, `messages.getRecentStickers` e os pacotes instalados
  (`messages.getAllStickers` + `messages.getStickerSet`). Enviar pelo documento (`InputDocument`).
- Evento `<p>.stickers` sem dados quando a lista mudar (a UI pede `stickers.list` de novo).

## Extensão 5: silenciadas e arquivadas

```ts
interface Chat {
  // ...campos anteriores
  /** Silenciada na conta (WhatsApp: mute do app state; Telegram: notify_settings.mute_until). */
  muted?: boolean;
  /** Até quando, epoch ms; ausente = para sempre. */
  mutedUntil?: number;
  /** Arquivada na conta (WhatsApp: archive do app state; Telegram: pasta de arquivadas). */
  archived?: boolean;
}
```

- Mudou na conta (inclusive pelo celular): emite `<p>.chat` com o valor novo.
- `mutedUntil` no passado vale como não silenciada.

| Método              | Params                 | Result                                                 |
| ------------------- | ---------------------- | ------------------------------------------------------ |
| `<p>.chats.archive` | `{ chatId, archived }` | `{}` arquiva (`true`) ou desarquiva (`false`) na conta |

- Exige `connected` e conversa no histórico (`not_found` fora dele). Muda primeiro na conta
  (WhatsApp: patch `archive` do app state apontando a última mensagem conhecida, pelo JID do
  telefone; Telegram: `folders.editPeerFolders` pasta 1 ou 0) e depois grava local e emite
  `<p>.chat`.
- WhatsApp: mensagem nova recebida em conversa arquivada desarquiva aqui (emite `<p>.chat`), salvo com
  "Manter conversas arquivadas" ligado na conta. Telegram: o servidor desarquiva e manda
  `updateFolderPeers`.
