# Fagulha: o que o código não conta

## Protocolo do Dino custom (NÃO MUDAR sem mudar o Dino junto)

Fonte da verdade: o código do Dino custom (`libdino/src/util/text_crypto.vala`, `dino_event.vala`,
`service/sticker_manager.vala`, `service/fallback_body.vala`).

- Corpo cifrado: `dinoenc:v2:` + base64(IV 16 bytes || AES-256-CBC/PKCS7). A chave são os **32
  primeiros bytes** de `VITE_FAGULHA_DINO_V2_KEY` (`@core/build/buildConfig`); no código só existe
  uma chave pública de exemplo, que é a dos testes.
  `dinoenc:v1:` é XOR legado: só se lê. Os testes usam vetores gerados pelo `openssl`.
- Evento e figurinha passam pelo MESMO cifrador: sempre decifrar antes de classificar.
- Eventos: `dinoevt:v2:party|space|attention`.
- Figurinha: `dinosticker:v1:base64:<mime>:<b64>` (inline) e `dinosticker:v1:<sha256>:<url>`
  (legado). `dinosticker:v2:<sha256>:<pedaços>:<mime>:<serviço>:<nó>` é nosso (PubSub), o Dino
  ainda não lê.
- Resposta: XEP-0461 + fallback XEP-0428 `"> " + citação (cada linha com "> ") + "\n"`, offsets
  em caracteres Unicode do texto ABERTO (antes de cifrar).
- Bloco de código: regex do Dino ` ```(\w*)\n(.*?)``` ` (DOTALL).

## O que é da empresa fica fora do código (o repositório é público)

- Servidor, domínio, nomes de pessoas, IPs e chaves NUNCA entram em código, teste, comentário,
  documentação ou mensagem de commit. Vêm do `.env.local` (`VITE_FAGULHA_*`, modelo em
  `.env.example`) e do `src-tauri/tauri.release.conf.json`, os dois fora do git; no CI são os
  secrets `FAGULHA_BUILD_ENV` e `FAGULHA_TAURI_CONFIG`. Anotação interna vai no `CLAUDE.local.md`.
- Exemplo em teste usa `example.com` e nome inventado.
- O instalador da tag leva essa configuração dentro: nunca vira artefato do Actions nem release.

## Recursos restritos por lista

- Lista única em `@core/access/privilegedUsers`, lida de `VITE_FAGULHA_RESTRICTED_USERS`. Vale para a
  criptografia, o WhatsApp e o Telegram (que para os demais não aparecem, não conectam e não
  notificam). Lista vazia: ninguém vê.
- Só quem está na lista usa e vê o cadeado (`isCryptoUser`). Os demais mandam tudo aberto e o
  cadeado some da tela, mas continuam DECIFRANDO o que recebem.
- No automático cifra só entre quem está na lista; manual "cifrado" eles ainda podem forçar com qualquer um.
- O Dino foi descontinuado na empresa e todos vão usar o Fagulha (decisão do dono, 2026-12-11).
  O protocolo dele continua só para ler o histórico cifrado; recurso novo não precisa funcionar no
  Dino. O Spark ainda existe: o que ele não entende tem que degradar para texto legível.

## Minha presença no WhatsApp e no Telegram

- Segue a presença resolvida do Fagulha (`isAvailableOnProviders`): online só em disponível/livre;
  ausente (manual ou automático) e ocupado tiram o online. E, como o WhatsApp Web, só com a aba
  daquela rede aberta e a janela em foco (`isOnlineOnProvider`, decisão do dono, 2026-12-18): no
  chat da empresa ou com a janela atrás de outra, não aparece online lá. Cada rede anuncia à parte.
  O sidecar nasce ausente e o app repete o `presence.set` a cada sidecar novo. NUNCA voltar a anunciar "available" fixo na conexão: era o que
  deixava o dono sempre online.

## WhatsApp: telefone e LID são a mesma conversa

- O WhatsApp manda a mesma pessoa às vezes pelo telefone (`@s.whatsapp.net`), às vezes pelo LID
  (`@lid`). Com o par conhecido (`whatsmeow_lid_map`), a conversa é SEMPRE a do telefone
  (`canonicalChat`, também no `ChatID` da mensagem). Gravar pelo LID duplicava a conversa na lista e
  deixava o contador preso na metade que ninguém abria.
- Ao abrir, o sidecar junta as conversas `@lid` que já têm telefone (`MergeAliasedChats`):
  mensagens, não lidas, silenciar/arquivar e os dados de download (`fagulha_whatsapp_media`).
- Lida no celular (`MarkChatAsRead`) zera aqui também. A tela marca como lida mesmo com resposta
  minha no fim (`pickReadTarget`); o sidecar não confirma mensagem minha, só zera o contador.

## Servidor (Openfire 5.1.2)

- **Sem TLS por decisão do dono**: 5223/7443 existem mas são instáveis. Conexão `ws://…:7070/ws/`.
- **Acesso de fora**: túnel da Cloudflare (`wss://<host>/ws/` → `http://<servidor>:7070`). O CSP
  libera `ws:` e `wss:`; o endereço é o campo "Servidor" do login (`@core/xmpp/serviceAddress`).
  Pelo túnel só passa o WebSocket: SOCKS5 (7777) e o modo nativo (IPs da LAN) não chegam, então
  arquivo de quem está fora vai pelo IBB. Keepalive de 60 s fica abaixo dos 100 s ociosos da
  Cloudflare.
- **Login só por SCRAM-SHA-1** (`@core/xmpp/scramSha1`). O build de navegador do xmpp.js desliga
  o SCRAM dele (`"browser": { "@xmpp/sasl-scram-sha-1": false }`); sem o nosso, o webview cairia
  em PLAIN e mandaria a senha legível. `pickSaslMechanism` recusa PLAIN de propósito.
- Stanza máximo de **1 MiB**: passou, o Openfire derruba a CONEXÃO.
- **Banco do Openfire em utf8mb4 desde 2026-12-18.** Antes era `latin1`: emoji de 4 bytes (📢)
  derrubava a gravação do LOTE inteiro do MAM (`BatchUpdateException`) e a da fila offline (mensagem que nunca chegou). Conversão com o Openfire parado. `body`/`stanza` viraram MEDIUMTEXT:
  o limite antigo de ~64 KB do MAM (que também era isso) acabou; vale o 1 MiB do stanza. A figurinha
  inline continua até 44 KB de corpo (`@core/stickers/stickerPolicy`) e maior vai pelo PubSub: o
  Dino e o Spark não mudaram. Tabela nova que o Openfire criar pode nascer `latin1` (o padrão do
  servidor é utf8mb4, mas confira).
- **Collation `utf8mb4_unicode_520_ci`, NUNCA `utf8mb4_0900_ai_ci`.** A 0900 é NO PAD (espaço no fim
  conta) e o Openfire tem grupo gravado ora com espaço no fim, ora sem.
  Com ela, gente saiu do grupo compartilhado e a presença sumiu para os outros (2026-12-18). A 520 é PAD SPACE como a `latin1_swedish_ci` antiga e
  distingue um emoji do outro.
- Roster do Openfire repete o contato que está em dois grupos compartilhados: `parseRoster` junta.
- Sem HTTP Upload e sem plugin Broadcast. Massa é uma mensagem normal para cada destinatário
  (`sendToMany`), NUNCA XEP-0033: o `MulticastRouter` do Openfire 5.1.2 passa o mesmo objeto
  para todos e, quando um recusa, o vira erro; os seguintes do laço ficavam sem (2026-12-18).
- PubSub aceita nó criado por usuário comum com `max_payload_size` 1 000 000 e 1000 itens
  (padrão: 5120 bytes, 1 item, sem persistência). Figurinha grande (`@core/stickers/stickerPubsub`):
  nó `fagulha-stickers-<usuário>` em `pubsub.<domínio>`, itens `<sha256>-<i>` de 700 000
  caracteres, conteúdo SEMPRE `dinoenc:v2` (mesmos pedaços com ou sem cadeado: não sobe duas
  vezes). Acima de ~25 KB com cadeado vai por aqui; teto de 10 MB. O Dino recebe a referência
  como texto.

## Transferência de arquivo

- A página NUNCA lê o arquivo inteiro: `stat_dropped_file` devolve nome e tamanho; o envio lê pelo
  Rust (`read_file_chunk`, só caminho acessível por `file_access`), e o recebido é gravado pelo Rust.
- Ordem: modo nativo (Fagulha ↔ Fagulha) → SI com SOCKS5 direto → SOCKS5 pelo proxy → IBB.
- **Proxy do Openfire**: `proxy.<domínio>` anuncia o streamhost na porta 7777. Testado de verdade: o Openfire
  confere o DST.ADDR e só liga as pontas depois do `activate` de quem envia.
- **DST.ADDR** = SHA-1 hex minúsculo de `SID + JID COMPLETO de quem envia + JID COMPLETO de quem
  recebe` (`connection.fullJid`; com JID sem recurso o proxy recusa).
- **Spark mandando para nós: aceitar SÓ `ibb`** quando a oferta traz IBB (`chooseAcceptMethods`),
  igual ao Dino (`legacy_si_file_transfers.vala`). Com `bytestreams` + `ibb` no aceite o Spark não
  manda os streamhosts nem o `open` do IBB, e o arquivo nunca chega (visto no fagulha.log em
  2026-12-14). Os dois métodos só para o SI de outro Fagulha (depois do `unreachable`), por causa
  do proxy.
- **Smack (Spark 3.0.2) recebendo de nós**: espera só o reply timeout (~5 s) pelo primeiro
  `query`/`open` depois do aceite: nada de pergunta ao usuário entre o aceite e o envio. Como alvo,
  dá 10 s para responder `streamhost-used`: o Rust conecta em todos os streamhosts em paralelo
  (`socks5::connect_first`, 6 s) e faz o handshake só no escolhido. O servidor SOCKS5 daqui ecoa o
  endereço na resposta (o Smack compara byte a byte). Depois de um SOCKS5 que falhou do lado dele,
  o Spark ignora o IBB: com Spark, o IBB só funciona se ele aceitou só IBB.
- Depois do aceite SI, o SOCKS5 ou o IBB tem 30 s para abrir; senão a tela mostra falha. Sem o
  prazo, o Spark que falhou no SOCKS5 deixava o recebido em 0% para sempre. Cada passo (oferta,
  métodos, streamhosts, falha) vai para o `fagulha.log` com `[ARQUIVO]`:
  `~/.local/share/dev.fagulha.desktop/logs` ou `%LOCALAPPDATA%\dev.fagulha.desktop\logs`.
- Streamhosts diretos: o IP que a máquina usa para chegar ao servidor XMPP primeiro (UDP
  `connect`, sem mandar nada), depois redes privadas; no máximo 3 (o Smack tenta um por vez).
- **Modo nativo** (`urn:fagulha:transfer:0`, `@core/xmpp/stanzas/fagulhaTransfer`): só com quem
  anuncia no disco. Quem recebe testa as URLs ANTES de responder; sem nenhuma, responde
  `unreachable` e quem envia manda SI com o MESMO id de cada arquivo (aceito sem perguntar de novo).
  As esperas de `done` são registradas antes da oferta: em rede rápida o `done` chega antes da
  resposta do IQ. O sha256 é calculado em streaming desde a abertura do servidor e pedido só no fim
  (`/files/<id>/sha256` espera o cálculo): calcular antes atrasaria o início de arquivos grandes.
- Pasta dos recebidos (`received_folder.rs`): padrão `Downloads/Fagulha`; outra se escolhida em
  Configurações. Quem escolhe é o diálogo nativo no Rust (`download-folder.json` na config do app):
  a página NUNCA manda caminho, senão liberaria para si qualquer pasta. As pastas de antes seguem
  liberadas (`all_dirs`): o arquivo antigo continua abrindo na conversa.
- Retomada: `<id>.part` + `<id>.json` em `.parciais` dentro da pasta dos recebidos (trocar de
  pasta abandona o parcial da antiga). Cancelar ou falhar apaga;
  app fechado no meio retoma ao conectar (`resumeDownloads`), se quem envia ainda estiver servindo
  (o servidor fecha após 15 min sem requisição).
- `sha2` compila otimizado também no perfil dev (`[profile.dev.package.sha2]`).

## Markdown das mensagens

- Só nas conversas da empresa (`RichText flavor="markdown"`). WhatsApp e Telegram ficam em `plain`:
  lá `*texto*` é negrito e o markdown mostraria itálico.
- O bloco ``` sai ANTES pela regex do Dino (`splitCodeBlocks`), que fecha mesmo sem quebra de linha;
  o markdown só vê o resto. Recuo de 4 espaços não vira código (`remarkWithoutIndentedCode`).
- HTML do remetente é aceito (decisão do dono), mas SEMPRE pelo `rehypeRaw` seguido do
  `rehypeSanitize` (`REHYPE_PLUGINS`): esquema do GitHub + `mark` (spoiler) e `u`. Nada de script,
  `on*=`, `javascript:`, `style` ou `iframe`. Nunca tirar o sanitizador nem inverter a ordem.
- Spoiler `||texto||` é nosso (estilo Discord): `remarkSpoiler` gera `<mark>` e a tela troca pelo
  componente que revela no clique. Prévia, notificação e citação da resposta usam `hideSpoilers`.

## Edição de mensagem (XEP-0308)

- `replaces` aponta sempre para a PRIMEIRA versão (`originalIdOf`), mesmo na segunda edição.
- Correção cuja original ainda não carregou fica na lista como mensagem própria e é absorvida quando
  a original chega pelo histórico (`absorbCorrections`): o MAM é lido de trás para frente.
- Correção não notifica, não conta como não lida e não repete efeito nem resposta de férias.
- O Dino só aceita editar em sala a ÚLTIMA mensagem (sem occupant-id). O Spark mostra como nova.

## Reações, apagar, salvas e lembretes

- Reação (XEP-0444) e "apagar" (XEP-0424) ficam em mapas à parte (`reactions`, `retractions` na
  store, por conversa e id), nunca dentro da mensagem: chegam antes da mensagem (MAM de trás para
  frente) e a tela consulta na hora de desenhar. Reação mais antiga não desfaz a mais nova.
- O id de referência é o da SALA (`serverId`) em sala e o da stanza na direta (`referenceIdOf`).
- O "apagar" leva corpo de aviso: é o que faz o Openfire guardar no histórico e o Spark avisar. Por
  isso a leitura procura `retract`/`reactions` ANTES do corpo. Só vale quando quem apaga é o autor.
- Reação vai sem corpo (o Spark mostraria como mensagem). O Openfire pode não guardar no histórico:
  a store persiste os dois mapas neste computador.
- Salvas e lembretes (`useSavedStore`) guardam cópia leve da mensagem (figurinha sem os bytes).
- A janela nasce escondida (`visible: false`) e o Rust mostra no `setup`, menos com `--hidden`
  (início automático). O início automático é ligado uma vez, só no app instalado.

## Esc, arquivar e copiar (como no WhatsApp Web)

- Esc fecha a conversa só quando não tem mais nada para fechar. Menu e painel registram uma camada
  (`useDismiss` faz isso sozinho; quem trata o próprio Esc usa `useEscapeLayer`), `<dialog open>`
  conta como camada, e campo que trata Esc no `onKeyDown` chama `preventDefault`. As camadas são
  lidas na CAPTURA (`useEscapeToClose`): o menu fecha no mesmo evento e, olhando depois, a conversa
  fecharia junto.
- Arquivada (chat da empresa) guarda QUANDO arquivou (`@core/chat/conversationArchive`): só
  mensagem mais nova que isso (mandada ou recebida) desarquiva. O MAM relido, a correção de
  mensagem antiga e ABRIR a conversa não (decisão do dono, 2026-12-18). É só deste computador (XMPP
  não tem arquivar). "Selecionar conversas" (botão direito) arquiva ou desarquiva várias.
- WhatsApp/Telegram arquivam na conta (`chats.archive` no sidecar); quem desarquiva com mensagem
  nova é a própria rede, que avisa o sidecar.
- Cópia com remetente só quando a seleção passa por 2+ mensagens (`data-copy-id` na linha,
  `useCopyWithSender`); dentro de uma mensagem copia o trecho como está.

## Enquete (`urn:fagulha:poll:0`, `@core/chat/poll`)

- É nossa: o Dino e o Spark não conhecem. A mensagem leva corpo LEGÍVEL (pergunta e opções
  numeradas, `buildPollFallback`) e o `<poll>` com o JSON; com cadeado, os DOIS passam pelo
  `dinoenc:v2`. `<poll>` inválido deixa a mensagem como o texto do corpo.
- Voto é `<vote id=<referência da enquete>>` com a lista inteira das opções, sem corpo e com
  `store`, como a reação: fica no mapa `votes` da store (persistido), o mais novo por pessoa vence.
  A referência é a mesma da reação (`referenceIdOf`: o id da sala na sala). Opção é só número.
- Não se encaminha (os votos ficam presos à original) nem se edita.

## Mensagem em massa e histórico do Spark

- Cada mensagem da massa leva `<mass xmlns="urn:fagulha:mass:0"/>` (`ChatMessage.mass`): o MAM
  guarda o elemento, então a marca aparece para quem mandou e quem recebeu, também depois de reabrir.
- Transcript do Spark (`@core/chat/sparkTranscript`): o NOME do arquivo é o CONTATO, não o dono.
  Arquivo com o meu nome veio do Spark de outra pessoa: a conversa é com o participante mais
  frequente. `<to>` sem JID ("fulano de tal") é aviso de transferência que o Spark grava para si:
  fica de fora. `<from>` sem JID ("Fulano - envio de mensagem em massa") é a massa do Spark. Data
  `yyyy-MM-dd HH:mm:ss.S z` com sigla (BRT) e milissegundo sem zero à esquerda. `_current.xml`
  repete as últimas 20: ignorado.
- O transcript NÃO tem id de mensagem. Na importação cada conversa é comparada com o MAM do mesmo
  período (`loadArchiveRange`, `withoutServerTwins`): gêmea = mesma direção, mesmo texto (ou texto
  que termina no outro depois de `\n`, o fallback de resposta/encaminhada que o Spark grava) e até
  2 min de diferença. Só o que o servidor NÃO tem é guardado, no banco local de mensagens (como
  qualquer outra, com `importedFrom: "spark"`); por isso importar exige estar conectado.
- NUNCA carregar o importado inteiro ao abrir a conversa: era o que o `useSparkHistory` fazia, e com
  17 anos de Spark a tela travava (a inserção na store é quadrática). Ele entra pela paginação do
  banco, na data dele. Página do banco só com Spark não basta: o servidor completa antes dele
  (`serverAnchorOf`, que ignora o importado), senão sobraria buraco entre o servidor e o Spark.
- O banco antigo `fagulha-spark` (conta|conversa) é copiado uma vez (`copied-from-spark`) e fica
  como estava, sem ser lido. Entre dois arquivos importados da mesma conversa (o meu Spark e o do
  contato) a tela mostra a primeira gêmea (`withoutImportedTwins`).

## Prévia de link e envio agendado

- A prévia vem do Rust (`src-tauri/src/link_preview.rs`) com o `reqwest`/`rustls`/`regex` que o
  plugin de atualização já traz. O provedor é o `ring` (obsoleto no rustls 0.23.48, `allow` de
  propósito): o `aws-lc-rs` exigiria cmake no build do Windows. O user-agent leva
  `facebookexternalhit` porque vários sites só entregam o Open Graph para robô de prévia.
- Agendada guarda a conta (`usuário@domínio`) e só sai por ela. Espera 20 s conectado antes de
  enviar: logo depois de conectar as salas ainda estão entrando e a mensagem para sala se perderia.

## Banco local de mensagens: a fonte é ele, o servidor só sincroniza (decisão do dono, 2026-12-18)

- O Openfire perde mensagem: corpo acima de 64 KB, e uma massa do Spark (`type=normal`
  com 📢) chegou ao vivo e nunca entrou no MAM. NÃO voltar a abrir a conversa só pelo servidor.
- IndexedDB `fagulha-messages:<conta>` (`@lib/messageDb`, `@features/history/localHistory`): tudo o
  que passa pelo `addMessages` é gravado (`onMessagesAdded`), menos arquivo, que tem banco próprio.
  A importação do Spark grava direto aqui. Mesma mensagem ao vivo e pelo MAM se junta pela chave `conversa|id`. Correção fica numa
  linha à parte, como chegou: o redutor absorve ao carregar.
- `useHistory`: ao abrir, o banco primeiro (100 mais novas) e então o servidor do mais novo para
  trás até a página cuja mais ANTIGA já estava aqui (no máximo 10 páginas). Rolando para cima, o
  banco; acabou o banco, o MAM com `end` = a mais antiga da tela. A chave da consulta tem `online`:
  reconectar sincroniza de novo.
- A leitura em segundo plano do arquivo inteiro (`messageIndexer`) grava no banco também. Os pontos
  de parada levam versão (`v2:me`, `v2:<sala>`): trocar a versão relê tudo uma vez.
- Na primeira vez, o índice da busca (texto já decifrado) é copiado com `putMissing` (marca
  `seeded-from-search`): figurinha não, o índice não tem os bytes.

## Busca em todas as conversas

- O servidor só enxerga o `dinoenc`: a busca é num índice LOCAL (IndexedDB `fagulha-search:<conta>`,
  `@lib/searchDb`) do texto já decifrado. Entra tudo que passa pelo `addMessages` (`onMessagesAdded`)
  e o histórico inteiro lido em segundo plano (`@features/search/messageIndexer`).
- O meu arquivo MAM sem `with` traz TODAS as diretas numa leitura só; sala é um arquivo por sala
  (marcadores). O ponto de parada (`before`) e a mensagem mais nova lida (`headAt`) ficam na
  store `crawl`: na volta, lê do mais novo até o `headAt` (o que chegou com o app fechado) e segue
  para trás. Não confiar em "página já conhecida": a lista lateral indexa as recentes ao conectar.
- A edição cai na chave da original (`conversa|id`) e guarda de quando é o texto (`textAt`): o
  histórico vem de trás para frente e a edição mais antiga não pode desfazer a mais nova.
- Abrir resultado antigo: `focusMessage` e a `MessageList` puxa páginas até a mensagem aparecer.

## Corretor ortográfico

- Próprio do Fagulha (`spellbook` no Rust, `src-tauri/src/spelling.rs`), com o dicionário dentro do
  binário. NÃO voltar para o corretor do webview: o `.aff` pt_BR do Fedora vem em ISO-8859-1 e o
  `.dic` em UTF-8, e assim até o Hunspell rejeita "estar"; o WebView2 depende do idioma do Windows.
  Como o dicionário foi convertido: `src-tauri/dictionaries/README.md`.
- Palavra com maiúscula no começo tem a sugestão calculada em minúscula (com maiúscula o
  dicionário sugere "Ao" para "Nao").
- O sublinhado é uma camada atrás do `<textarea>` com as MESMAS classes (`SpellTextarea`): fundo
  do campo vai no `wrapperClassName`, senão cobre o sublinhado.

## Barra de tarefas do Windows (`src-tauri/src/taskbar.rs`)

- Toda notificação pisca o ícone (`notify_message` chama `taskbar::flash`).
- Janela escondida não tem botão na barra: volta minimizada sem foco. O `minimize` + `show` depois do
  `ShowWindow` cru é para o estado interno do Tauri acompanhar; sem ele o "fechar" não esconde mais.
- O número é um PNG desenhado pela página e reaplicado a cada `TaskbarButtonCreated`.
- NÃO usar o `set_overlay_icon` do Tauri: o tao não chama `HrInit` e o Windows ignora o número sem
  erro (o pisca funcionava, o contador não). O `ITaskbarList3` é chamado direto pelo crate `windows`.
  Erro ali vai para `%LOCALAPPDATA%\dev.fagulha.desktop\logs\fagulha.log`.
- Com a janela sem foco, a conversa aberta também conta como não lida (`isWindowFocused`); volta a
  zero quando a janela ganha foco (`useMarkDisplayed`).
- Notificação só com quem enviou, em qualquer sistema (decisão do dono, 2026-12-18): o texto da
  mensagem é a opção `notificationText` em Configurações, desligada por padrão
  (`@core/chat/notificationText`).

## Janela principal no Windows (`create_main_window`, `src-tauri/src/lib.rs`)

- A janela NÃO é criada pelo Tauri (`"create": false`): o `setup` cria, primeiro escondida e, se o
  WebView2 recusar, visível (o início automático esconde logo depois). Numa máquina com a sessão
  do Windows aberta havia muito tempo, o WebView2 recusava TODA janela-mãe escondida com 0x80070578
  ("identificador da janela inválido") e aceitava a visível; reiniciar resolvia e programas Java da
  máquina tinham o mesmo erro (2026-12-15). Não voltar a criar só escondida.

## Log de abertura e panic (`src-tauri/src/app_log.rs`)

- Toda abertura grava `[INICIO] Fagulha <versão> abrindo …`; abrir de novo com o app rodando grava
  "aberto de novo" (a cópia já aberta é que mostra a janela: se ela travou, nada aparece). Panic
  grava `[PANIC]` com arquivo e linha, pelo hook instalado ANTES do Tauri (a pasta sai das variáveis
  de ambiente). Sem isso o Windows (sem console, `panic = "abort"`) fechava sem rastro.
- No Windows o app de janela não escreve no cmd; para ver a saída, redirecionar para arquivo.

## Memória do webview (medida em 2026-12-18)

- ~300 MB no processo da página, mas o heap vivo do JS é ~25 MB: o resto é lixo da abertura (ler e
  decifrar o MAM), que o JavaScriptCore demora a devolver, e o próprio WebKit. Migrar para GPUI/Rune
  foi avaliado: economizaria só a parte do WebKit, ao custo de reescrever o app.
- Imagem na conversa e na galeria vai pela miniatura (`thumbnails.rs`, `useThumbnail`): o webview
  decodifica no tamanho do ARQUIVO (print de 1906×1001 num balão de 288 px = 7,6 MB). O visualizador
  abre o original. GIF e imagem até 576 px voltam como estão.
- `webview_memory.rs`: cache `DocumentBrowser` no WebKitGTK; no Windows, `MemoryUsageTargetLevel`
  baixo com a janela escondida ou minimizada.
- Figurinha recebida confere "já salva" pelo hash (`useSaveSticker`), nunca carregando a coleção.
- Para medir: build `tauri build --debug --no-bundle` com `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9333`
  (o instalado não tem devtools e o single-instance impede os dois abertos). O domínio `Memory` do
  inspetor separa javascript, images e other; `Heap.snapshot` mostra os objetos.

## Arquivo de sessão anterior na conversa

- Arquivo por SI não fica no MAM: `restoreFileRecords` o recoloca com a data original. Enquanto o
  histórico não chega ao começo, arquivo mais antigo que a mensagem mais antiga carregada fica
  escondido (`withoutDetachedFiles`). Sem isso ficava no topo com um buraco, e "Carregar mais
  antigas" enchia o meio da lista sem mudar o topo.

## Testes contra o servidor real

- Usuário de teste: pergunte ao dono. **Nunca mande mensagem a ninguém**; se precisar testar
  envio, mande para a própria conta.
- Sem presença (só IQ) as mensagens offline do usuário ficam guardadas. Publicar presença
  entrega as offline para a sessão de teste.

## Atualização automática

- Endpoint (`tauri.release.conf.json`) e `pubkey` (`tauri.conf.json`) vão DENTRO do app instalado. Trocar
  qualquer um deles, ou perder a chave privada, deixa quem já instalou sem atualização: só mudar com uma versão de transição que
  ainda aceite o antigo.
- `dangerousInsecureTransportProtocol`: o servidor é HTTP (sem TLS, decisão do dono). Quem garante
  o instalador é a assinatura, conferida pelo plugin antes de instalar.
- Linux publica SÓ a chave `linux-x86_64-rpm` (nada de `linux-x86_64`, que o `.deb`/AppImage
  usariam para instalar um rpm). Windows publica `windows-x86_64-nsis` e `windows-x86_64`.
- Só a tag `v*` (e PR/manual) dispara o workflow: push na `main` não roda nada. Com a main no
  gatilho, empurrar main + tag fazia o build completo duas vezes.
- O `latest.json` sobe por ÚLTIMO: antes dele o app não pode ver versão cujo instalador ainda não
  chegou. A tag `vX.Y.Z` tem que bater com o `package.json` (o workflow recusa).
- `createUpdaterArtifacts` só no `tauri.release.conf.json`: ligado, exige a chave privada em qualquer
  `tauri build`. Sem o `--config` dele o build sai público (sem `.sig` e sem endpoint).
- O `.rpm` tem que sair assinado com GPG (`TAURI_SIGNING_RPM_KEY`): o rpm 6 do Fedora 45 recusa
  pacote sem assinatura, e o updater chama `rpm -U` sem opção nenhuma (os `installer_args` só valem
  no Windows). O app pedia a senha e falhava com "does not verify: no signature" (visto em
  2026-12-15). Cada máquina importa `fagulha-rpm.asc` uma vez; trocar essa chave obriga todo
  mundo a importar de novo. O workflow confere a assinatura antes de publicar.

## Convenções deste repositório

- Sem biblioteca interna: componentes de interface são do próprio projeto (`@components/ui`).
- Aliases em `tsconfig.json` E `bunfig.toml`; `aliases.unit.test.ts` reprova se divergirem e se
  houver import relativo.
- Despacho por tipo sempre por mapa (`*_VIEWS`, `*_HANDLERS`, `*_READERS`), nunca `if/else`.
- Cor nova entra no `@theme` do `index.css` como `light-dark(claro, escuro)`; nada de `text-white`
  ou `bg-black/…` sobre fundo do tema (use `ink-50` e `well`). Trecho escuro nos dois temas: classe
  `scheme-dark`. O `cssTarget` do Vite não pode baixar: ele reescreve o `light-dark()` e o botão de
  tema para de funcionar só no app instalado.
- Cor de destaque (`@core/theme/accent`): cada `[data-accent=…]` do `index.css` redefine os tons
  `brand`/`ember`. Tom novo de `brand` ou `ember` entra em TODOS os blocos, senão fica laranja na
  cor escolhida. Destaque sempre por `brand-*`/`ember-*`, nunca hex fixo.
- Commit sem assinatura de ferramenta.
