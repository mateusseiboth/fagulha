# Fagulha

Mensageiro desktop (Windows e Linux) para o Openfire da empresa, compatível com um **Dino custom** e com o **Spark**. Tem abas separadas de WhatsApp e Telegram, só para uso local.

![logo](src/assets/logo.svg)

## O que já faz

- Login XMPP por WebSocket com **SCRAM-SHA-1** (nunca PLAIN: o servidor não tem TLS), login
  automático com a senha no cofre do sistema (Secret Service / Credential Manager).
- Endereço do servidor configurável no login (botão "Servidor"): `ws://<servidor>:7070/ws/` na
  rede interna, `wss://` de um túnel (Cloudflare) por fora. Só o host vira `wss://<host>/ws/`.
  Por fora, figurinha, imagem inline e avatar funcionam (vão no WebSocket); arquivo só pelo IBB.
- Contatos por grupo compartilhado, com presença (grupo fechado continua fechado ao reabrir o app);
  conversas; salas favoritas (formato do Spark e
  do Dino).
- **Histórico guardado neste computador** (IndexedDB, um banco por conta): tudo o que chega, sai
  ou vem do servidor fica gravado, e a conversa abre daqui na hora, também sem conexão. O servidor
  (MAM) só sincroniza: ao abrir traz o que chegou depois, e ao rolar para cima é consultado quando
  o banco local acabou. Mensagem que o servidor não arquivou continua na conversa. Carbons: o que
  você manda pelo Dino aparece aqui e vice-versa.
- **Cadeado por conversa** no protocolo do Dino custom (`dinoenc:v2`), só para quem está na
  lista restrita do build: automático (cifra entre eles quando usam Dino ou Fagulha), sempre cifrar ou sem
  criptografia. Os demais mandam aberto, sem a opção, e leem normalmente o que chega cifrado.
- Resposta a mensagem (XEP-0461, com o mesmo fallback do Dino), blocos de código com realce,
  links clicáveis.
- **Markdown completo** (GFM) nas conversas da empresa: títulos, negrito, itálico, tachado, código,
  citação, listas, lista de tarefas, tabela, link e linha divisória. `||texto||` é spoiler,
  revelado no clique (na prévia, na notificação e na citação aparece `[spoiler]`). Digitar `/` no
  começo da linha ou depois de espaço abre o menu de formatação (setas, Enter/Tab, Esc);
  Ctrl+B e Ctrl+I envolvem a seleção. HTML também vale (`<u>`, `<details>`, `<img>`…), limpo
  pelo sanitizador: script, atributo de evento, `javascript:`, `style` e `iframe` não passam. Dino e Spark recebem
  o markdown como texto puro; WhatsApp e Telegram continuam em texto simples.
- **Encaminhar**: seleciona mensagens (texto, código, figurinha) e manda para uma ou mais conversas,
  marcadas "Encaminhada de Fulano". O Spark recebe a etiqueta como primeira linha do texto; arquivo
  não se encaminha.
- **Editar mensagem** (XEP-0308): o lápis ao lado da minha mensagem de texto, em conversa direta ou
  sala. Fagulha e Dino trocam o texto no lugar, com a marca "editada"; o Spark não conhece edição e
  mostra o texto corrigido como mensagem nova. Encaminhada não se edita.
- **Reagir com emoji** (XEP-0444) e **apagar para todos** (XEP-0424), no carinha e nos três pontos
  ao passar o mouse na mensagem. O Spark não mostra reação; da mensagem apagada ele recebe o aviso
  "Mensagem apagada.".
- **Salvar mensagem** e **lembrete** (20 minutos, 1 hora, 3 horas ou amanhã às 9h), pelos três
  pontos. Ficam na aba **Salvas**; o lembrete toca como notificação, mesmo se venceu com o app
  fechado (toca ao abrir).
- **Envio agendado**: o relógio ao lado do botão de enviar (1 hora, 3 horas, amanhã às 8h, segunda
  às 8h ou data e hora à escolha). As agendadas ficam numa faixa em cima do campo, com enviar
  agora, editar e cancelar. Guardadas neste computador, por conta: com o app fechado na hora, saem
  quando ele abrir e conectar (20 s depois de conectar, para as salas já estarem de volta).
- **Buscar em todas as conversas** (Ctrl+Shift+F ou o botão ao lado do "Buscar" da lista): procura no
  texto já decifrado (inclusive o cifrado) e no nome dos arquivos, sem acento e sem caixa. Abre a
  conversa na mensagem, puxando o histórico até ela. O índice fica neste computador (IndexedDB, um
  por conta): entra tudo que chega e, em segundo plano, o histórico inteiro do servidor (o meu
  arquivo e o de cada sala), continuando de onde parou. Só as conversas da empresa.
- **Prévia de link**: título, descrição e imagem do primeiro link da mensagem, buscados pelo Rust
  (`link_preview`, até 512 KB do HTML, 8 s). Link em código ou spoiler não ganha prévia. Desliga
  em Configurações.
- **Ctrl+J** em qualquer tela (inclusive WhatsApp e Telegram): digita parte do nome e vai direto
  para a conversa ou sala.
- **Fixar conversa** no topo (botão direito na conversa), **rascunho por conversa** (o texto fica
  ao trocar de conversa e ao reabrir o app, também no WhatsApp e no Telegram) e **ficha do contato**
  (clique no nome no topo da conversa: cargo, setor, e-mails e telefones do vCard do servidor).
- **Como no WhatsApp Web**, nas três abas: **Esc** fecha uma coisa por vez (resposta, busca,
  galeria) e por fim a conversa, voltando para a tela vazia; **Arquivar** (botão direito na
  conversa) tira a conversa da lista até chegar mensagem nova, com a seção "Arquivadas" no topo (a
  busca acha as arquivadas também). No WhatsApp e no Telegram o arquivar vale na conta e o celular
  acompanha. "Selecionar conversas" (botão direito) arquiva várias de uma vez; abrir uma arquivada
  não a desarquiva, só mensagem nova. **Copiar** uma seleção que passa por várias mensagens leva
  `[hora, data] Nome:` em cada linha.
- **Clicar na citação** de uma resposta vai até a mensagem original (busca o histórico se precisar)
  e **botão de descer** com quantas chegaram enquanto você lia mais acima, nas três abas.
- **Selecionar mensagens** (três pontos ou o botão de encaminhar): copiar todas com remetente,
  apagar para todos (se todas forem suas) ou encaminhar.
- **Enquete** (botão de gráfico no campo de mensagem), em conversa direta ou sala: escolha única
  ou várias respostas, votos ao vivo e quem votou ao passar o mouse. Dino e Spark recebem a
  pergunta e as opções como texto.
- **Corretor ortográfico em português**, igual no Linux e no Windows, com o dicionário dentro do app
  (VERO, o pt_BR do LibreOffice): sublinha a palavra errada, acentua sozinho no espaço quando só
  existe uma forma acentuada ("nao" vira "não"; Backspace logo depois desfaz) e mostra sugestões e
  "Adicionar ao dicionário" no botão direito. Não confere código, link, sigla, abreviação de
  conversa (vc, pq, blz) nem nome de contato.
- **Configurações**: trocar a senha (XEP-0077, grava a nova no cofre do sistema) e iniciar com o
  sistema (ligado na primeira vez; abre direto na bandeja, sem mostrar a janela).
- Figurinhas (`dinosticker:v1`): coleção local, adicionar por arquivo, arrastar ou colar, salvar
  figurinha recebida. As grandes (acima de ~570 KB, até 10 MB) vão em pedaços pelo PubSub do
  servidor (`dinosticker:v2`), que só o Fagulha lê por enquanto.
- Efeitos `/attention` (traz a janela para frente, mesmo minimizada), `/party` e `/space`.
- Alertas do servidor (mensagens `headline`) em banner e notificação.
- Mensagem em massa: uma mensagem para cada destinatário, separando sozinho quem recebe cifrado de
  quem recebe aberto. A bolha mostra "Mensagem em massa" (`<mass xmlns="urn:fagulha:mass:0"/>`),
  dos dois lados e também no histórico.
- **Importar o histórico do Spark** (Configurações): escolhe a pasta (abre na do Spark da conta) e
  cada transcript `.xml` vai para a conversa do contato certo, inclusive arquivo copiado do Spark de
  outra pessoa. O que o servidor já tem não é importado de novo; o resto vai para o histórico
  guardado neste computador, aparece na conversa conforme se rola até a data dele e entra na busca.
- Presença manual (disponível, ausente, ocupado) e **ausente automático depois de um tempo sem
  usar o computador** (2 minutos por padrão, ajustável em Configurações, ou nunca), inclusive com o
  app minimizado.
- **Tema claro e escuro** pelo botão de sol/lua na barra lateral. Cada cor é um par no
  `src/index.css` (`light-dark(claro, escuro)`), com contraste conferido em teste.
- **Cor de destaque** nas Configurações: laranja (padrão), azul, turquesa, verde, roxo ou rosa. A
  escolha vira `data-accent` na raiz e o `index.css` troca as variáveis `brand` e `ember`.
- Bandeja do sistema: fechar a janela não desconecta.
- A notificação mostra só quem enviou; o texto da mensagem é opção em Configurações > Notificações.
- Arquivos recebidos vão para `Downloads/Fagulha`, ou para a pasta escolhida em Configurações >
  Arquivos recebidos ("Voltar para a padrão" desfaz). Os já recebidos continuam abrindo.
- **Windows**: o ícone da barra de tarefas mostra
  o número de não lidas e pisca até a janela ser aberta; fechada para a bandeja, ela volta
  minimizada na barra para poder piscar (como o Spark).
- **Arquivos de qualquer tamanho** (testado o fluxo com 1 GB; pensado para 4 GB ou mais), sem
  carregar o arquivo na memória: a página só vê caminho, nome, tamanho e progresso; ler, mandar e
  gravar fica no Rust. Progresso com velocidade e tempo restante, cancelar dos dois lados.

## Transferência de arquivo

O servidor não tem HTTP Upload: o arquivo vai direto entre os computadores, e o contato precisa
estar conectado. O caminho é escolhido sozinho, nesta ordem:

1. **Rede local (Fagulha com Fagulha)**: quando o recurso do outro lado anuncia
   `urn:fagulha:transfer:0`. Quem envia abre um servidor HTTP numa porta aleatória, só com os
   arquivos da oferta e protegido por um token de uso único. Quem recebe testa as URLs (um IP por
   interface), baixa em 4 pedaços paralelos de 8 MB com `Range` para
   `.parciais` dentro da pasta dos recebidos, retoma do ponto em que parou (queda de rede ou app fechado) e
   confere o sha256 antes de dar o nome final. Uma oferta pode ter vários arquivos.
2. **SOCKS5 direto (XEP-0065, dentro do SI/XEP-0096)**: é o que o Spark usa. Quem envia escuta
   numa porta aleatória em todas as interfaces.
3. **SOCKS5 pelo proxy do Openfire** (`proxy.<domínio>`, porta 7777): quando os dois computadores
   não se enxergam.
4. **IBB (XEP-0047)**, o caminho lento: blocos de 4 KB dentro do XMPP. Arquivo acima de 20 MB
   pede confirmação antes.

Se a rede local não conectar, o Fagulha cai para o SOCKS5 pelo proxy e por fim o IBB, sem
perguntar de novo a quem recebe. No Windows o firewall pode pedir permissão na primeira vez que o
app abrir uma porta: é preciso permitir para a conexão direta funcionar (sem ela, vai pelo proxy).

O cartão do arquivo mostra o caminho em uso (rede local, direto, pelo servidor ou caminho lento),
a velocidade, o tempo restante e o botão de cancelar. Cancelar fecha o socket ou a sessão IBB e
avisa o outro lado quando o protocolo permite.

## Rodando

Pré-requisitos: Bun, Rust (1.92+), e no Linux o `webkit2gtk-4.1` de desenvolvimento.

```bash
bun install
bun run tauri dev        # app desktop
bun run dev              # só a interface no navegador (sem ociosidade do sistema nem cofre)
```

### Configuração do build

O que é de cada empresa fica fora do código. Copie `.env.example` para `.env.local`: servidor
padrão, lista de quem vê o cadeado, o WhatsApp e o Telegram, e as chaves do `dinoenc`. Sem o
arquivo, o app aponta para `localhost`, ninguém vê os recursos restritos e o `dinoenc` usa uma
chave pública de exemplo. A chave vai dentro do instalador: quem tem o instalador pode extraí-la.

```bash
bun run tauri build --bundles rpm      # sem assinatura e sem atualização automática
```

Para publicar com atualização automática, crie `src-tauri/tauri.release.conf.json` (fora do git):

```json
{
  "bundle": { "createUpdaterArtifacts": true },
  "plugins": { "updater": { "endpoints": ["https://updates.example.com/latest.json"] } }
}
```

Endereço `http://` também precisa de `"dangerousInsecureTransportProtocol": true`. Num fork, troque
também o `plugins.updater.pubkey` do `tauri.conf.json` pela sua chave.

```bash
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/fagulha.key)"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat ~/.tauri/fagulha.key.password)"
bun run tauri build --config src-tauri/tauri.release.conf.json --bundles rpm      # Linux
bun run tauri build --config src-tauri/tauri.release.conf.json --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis   # Windows
```

## Atualização automática e CI

- **GitHub Actions** (`.github/workflows/build.yml`): a tag `v*` e todo PR rodam oxfmt,
  oxlint, tsc, `bun test`, `go vet`/`go test` e geram o `.rpm` e o `.exe` como artefatos do run.
- **Lançar versão**: suba a versão no `package.json` (o `tauri.conf.json` lê de lá), faça o commit
  e `git tag vX.Y.Z && git push --tags`. O workflow confere que a tag bate com o `package.json`,
  monta o `latest.json`, envia tudo para o servidor de atualização (o `latest.json` por último).
  O instalador da tag leva a configuração da empresa, então não vira artefato nem release no GitHub.
- **No app**: ao abrir e a cada 5 minutos o Fagulha consulta o `latest.json` do servidor de atualização. Com
  versão nova aparece um aviso no canto com "Atualizar e reiniciar"; em Configurações fica a versão
  atual e o botão "Procurar atualização". O instalador só é aceito com a assinatura da chave do
  projeto (`plugins.updater.pubkey`).
- **Linux (rpm)**: o rpm do Fedora 45 recusa pacote sem assinatura GPG, e o updater roda
  `rpm -U` puro. O `.rpm` sai assinado pela chave `src-tauri/rpm/fagulha-rpm.asc` (impressão digital
  `5865A86FC277544E37AB7333B318B713E7DCC7A7`), e cada máquina importa a chave **uma vez**:
  `sudo rpm --import src-tauri/rpm/fagulha-rpm.asc`. Sem isso o app pede a senha e a
  instalação falha ("does not verify").
- **Servidor**: `update-server/` (Bun, Docker), em `/srv/fagulha-updates` no servidor. Detalhes no
  [README dele](update-server/README.md).
- **Secrets do repositório**: `FAGULHA_BUILD_ENV` (conteúdo do `.env.local`), `FAGULHA_TAURI_CONFIG`
  (conteúdo do `tauri.release.conf.json`), `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`,
  `TAURI_SIGNING_RPM_KEY` e `TAURI_SIGNING_RPM_KEY_PASSPHRASE` (GPG do rpm, em
  `~/.tauri/fagulha-rpm.key` e `.key.password`), `FAGULHA_UPDATE_UPLOAD_URL` (rota pública que chega no servidor) e `FAGULHA_UPDATE_UPLOAD_KEY`
  (o `UPLOAD_KEY` do `.env` do servidor).

## Servidor

| Item     | Valor padrão              |
| -------- | ------------------------- |
| Endereço | `ws://localhost:7070/ws/` |
| Domínio  | `localhost`               |

Outro padrão entra no build por `VITE_FAGULHA_SERVICE` e `VITE_FAGULHA_DOMAIN`. Os dois também podem ser trocados na tela de login, em **Servidor**.

## Qualidade

```bash
bun run check   # oxfmt --check, oxlint, tsc --noEmit (TypeScript 7) e bun test
```

## Estrutura

```text
src/core/        regras puras e testadas (protocolo do Dino, XMPP, cadeado, presença, chat)
src/features/    telas e hooks por assunto (auth, chat, sidebar, stickers, presence, mass…)
src/stores/      zustand
src/components/  componentes de interface do projeto
src-tauri/       casca Rust: ociosidade do sistema, cofre de senhas, bandeja, transferência
                 de arquivo (SOCKS5, HTTP da rede local, leitura e gravação aos pedaços)
sidecar/         WhatsApp e Telegram em Go (processo separado, dados só locais)
update-server/   servidor de atualização (latest.json + instaladores) e o script do CI que o monta
docs/            protocolo do sidecar e logo de referência
```

## WhatsApp e Telegram

Os botões ficam escondidos na barra lateral: **Ctrl+B** mostra e esconde. WhatsApp e Telegram são
só para quem está em `VITE_FAGULHA_RESTRICTED_USERS` (`@core/access/privilegedUsers`); para os demais não aparecem nem
conectam.

Ficam num processo Go à parte (`sidecar/`), empacotado junto com o app, com dados e contatos
**100% separados** do XMPP e guardados só neste computador (`<dados do app>/sidecar`). O contrato
está em [docs/sidecar-protocol.md](docs/sidecar-protocol.md).

- **WhatsApp**: "Mostrar código" e ler o QR no celular (Aparelhos conectados).
- **Telegram**: na primeira vez pede o `api_id` e o `api_hash` (criados em my.telegram.org, API
  development tools), guardados no cofre do sistema; depois número, código e, se houver, a senha de
  duas etapas.
- Conectado uma vez, reconecta sozinho ao abrir o app. "Desconectar" apaga a sessão e o histórico
  local daquele serviço.

O sidecar é compilado antes de cada `tauri dev`/`tauri build` (`bun run sidecar:build`, precisa do Go
em `/usr/local/go/bin/go` ou na variável `GO`).

## Licença

[GPL-3.0](LICENSE), a mesma do Dino, de onde vieram os efeitos da conversa. O dicionário em
`src-tauri/dictionaries` é do projeto VERO e segue a [licença dele](src-tauri/dictionaries/COPYING).
