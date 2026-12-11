# fagulha-sidecar

Sidecar Go do Fagulha. Fala com a UI por JSON Lines no stdin/stdout (contrato em
[`../docs/sidecar-protocol.md`](../docs/sidecar-protocol.md)); o stderr é só log.

Dois providers isolados, cada um com a própria pasta e o próprio SQLite:

| Provider | Biblioteca            | Pasta                            | Login                       |
| -------- | --------------------- | -------------------------------- | --------------------------- |
| WhatsApp | `go.mau.fi/whatsmeow` | `<data-dir>/whatsapp/fagulha.db` | QR (`whatsapp.qr`)          |
| Telegram | `github.com/gotd/td`  | `<data-dir>/telegram/fagulha.db` | telefone, código, senha 2FA |

O arquivo de cada provider guarda a sessão e o histórico local de chats e mensagens. Ao lado dele ficam
`avatars/` (fotos de perfil, cache de 24 h) e `media/<chat>/<mensagem>-<nome>` (arquivos baixados e
cópias do que foi enviado). Provider sem
flag responde `provider_disabled` e não abre arquivo nem conexão. Se um provider não conseguir abrir
os dados, só ele responde `internal`; o outro continua funcionando.

## Requisitos

- Go 1.27 em `/usr/local/go/bin/go` (`export PATH=/usr/local/go/bin:$HOME/go/bin:$PATH`)
- `golangci-lint` em `~/go/bin` (só para `make lint`)
- Sem CGO: o SQLite é o `modernc.org/sqlite` (puro Go), usado também pelo `sqlstore` do whatsmeow.

## Comandos

```sh
make test           # go test -race ./...
make lint           # gofmt, go vet, golangci-lint
make build-linux    # dist/linux-amd64/fagulha-sidecar
make build-windows  # dist/windows-amd64/fagulha-sidecar.exe (cross-compile, CGO_ENABLED=0)
make build          # os dois
```

Sem o Makefile:

```sh
CGO_ENABLED=0 GOOS=linux   GOARCH=amd64 go build -o fagulha-sidecar      ./cmd/fagulha-sidecar
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -o fagulha-sidecar.exe  ./cmd/fagulha-sidecar
```

## Rodando

```sh
fagulha-sidecar --data-dir <pasta> [--whatsapp] [--telegram]
```

| Flag         | Obrigatória | Efeito                |
| ------------ | ----------- | --------------------- |
| `--data-dir` | sim         | raiz dos dados locais |
| `--whatsapp` | não         | liga o WhatsApp       |
| `--telegram` | não         | liga o Telegram       |

| Variável            | Uso                                          |
| ------------------- | -------------------------------------------- |
| `TELEGRAM_API_ID`   | id numérico do app criado em my.telegram.org |
| `TELEGRAM_API_HASH` | hash do mesmo app                            |

Sem as duas variáveis o Telegram abre só o histórico local; `connect` e `login.*` respondem
`auth_required` pedindo a configuração.

Exemplo:

```sh
echo '{"id":"1","method":"whatsapp.status"}' | ./fagulha-sidecar --data-dir /tmp/fagulha --whatsapp
# {"id":"1","result":{"state":"disconnected"}}
```

O processo termina quando o stdin fecha (respostas pendentes são enviadas antes) ou com SIGINT/SIGTERM.
Códigos de saída: `0` normal, `1` falha ao ler o stdin, `2` argumentos inválidos.

## Comportamento que a UI precisa saber

- `whatsapp.connect` sem sessão devolve `pairing` e emite `whatsapp.qr` a cada QR novo. Com sessão,
  devolve `connecting` e emite `whatsapp.status` `connected` quando a conexão fecha.
- `telegram.connect` sem sessão salva responde `auth_required`: a UI segue para `telegram.login.phone`.
  `login.phone` → `code_required`; `login.code` → `connected` ou `password_required`;
  `login.password` → `connected`. Código ou senha errados respondem `invalid_request` e mantêm o estado.
- `messages.send` e `messages.markRead` exigem `connected` (`not_connected` fora disso).
  `chats.list` e `messages.list` funcionam offline com o histórico local.
- No Telegram, `messages.list` online busca no servidor a parte mais antiga que falta no histórico local.
  O WhatsApp só tem o que chegou por mensagem ou pela sincronização de histórico do pareamento.
- `logout` (ou o aparelho desvinculado pelo celular) apaga a sessão **e** o histórico local daquele provider.
- `Chat.title` e `senderName` nunca vêm vazios. WhatsApp: nome da agenda, push name, nome comercial,
  nome que veio na mensagem ou no history sync e, por fim, o número formatado (`+55 67 99999-8888`).
  Conversas com JID LID (`...@lid`) são diretas; o nome é procurado pelo LID e pelo número pareado no
  store do whatsmeow. Um título de reserva (número, "Grupo", "Canal", "Usuário 123") nunca substitui um
  nome real no histórico; quando chega um nome novo, o chat é atualizado e sai `<p>.chat`.
- Mídia recebida traz `kind` (`voice` para mensagem de voz), `mime`, `size`, `durationSeconds`,
  `width`/`height`, `caption` e, no WhatsApp, `thumbnail` (JPEG base64 que vem na mensagem). Nada é
  baixado sozinho: `media.download` baixa para `media/` e grava `media.path` no histórico. No WhatsApp só
  baixa o que chegou a partir desta versão (os dados de download ficam em `fagulha_whatsapp_media`);
  mensagens antigas respondem `not_found`.
- `messages.sendMedia` lê o arquivo (até 100 MB). Figurinha vira WebP 512x512 sem perda, em Go puro
  (GIF animado vira figurinha estática do primeiro quadro). `voice` só sai como mensagem de voz se o
  arquivo for Ogg/Opus; senão sai como áudio. A cópia do que foi enviado fica em `media/`.
- `avatar` nunca falha por rede: desconectado ou com erro, devolve o cache (ou `{}`).
- A legenda de imagem, vídeo e documento vai em `media.caption`, não em `text`.
- Ids de conversa: WhatsApp usa o JID (`5511...@s.whatsapp.net`, `...@g.us`); Telegram usa
  `user:<id>`, `chat:<id>` ou `channel:<id>`.

## Estrutura

```
cmd/fagulha-sidecar/   main: flags, sinais, stdin/stdout
internal/app/          config e montagem dos providers (factory por provider)
internal/server/       leitura das linhas e despacho concorrente
internal/protocol/     envelope, códigos de erro, writer thread-safe
internal/provider/     interface Provider, roteador por prefixo, StatusTracker, providers indisponíveis
internal/chat/         regras compartilhadas de histórico e handlers comuns (chats, mensagens, envio, leitura)
internal/history/      store SQLite de chats e mensagens (migrações só aditivas)
internal/files/        pastas de fotos e mídia, nomes de arquivo saneados, cache de fotos
internal/imaging/      figurinha WebP 512x512 e miniatura JPEG, em Go puro
internal/database/     abertura do SQLite (modernc, WAL)
internal/whatsapp/     provider, adaptador whatsmeow, tradutor de mensagens
internal/telegram/     provider, adaptador gotd, stores de sessão e de peers, tradutor
internal/testkit/      fakes compartilhados pelos testes
```

Os clientes externos (whatsmeow, gotd) ficam atrás das interfaces `whatsapp.Client` e
`telegram.Client`; os testes usam fakes e nunca conectam a uma conta real.
