# Fagulha

Mensageiro desktop (Windows e Linux) para o Openfire da empresa, compatível com o **Dino custom**
(`~/dev/dino`) e com o **Spark**. Tem abas separadas de WhatsApp e Telegram, só para uso local.

![logo](src/assets/logo.svg)

## O que já faz

- Login XMPP por WebSocket com **SCRAM-SHA-1** (nunca PLAIN: o servidor não tem TLS), login
  automático com a senha no cofre do sistema (Secret Service / Credential Manager).
- Contatos por grupo compartilhado, com presença; conversas; salas favoritas (formato do Spark e
  do Dino).
- Histórico do servidor (MAM), carregado ao rolar para cima. Carbons: o que você manda pelo Dino
  aparece aqui e vice-versa.
- **Cadeado por conversa** no protocolo do Dino custom (`dinoenc:v2`), só para marcos, veronica e
  camila: automático (cifra entre os três quando usam Dino ou Fagulha), sempre cifrar ou sem
  criptografia. Os demais mandam aberto, sem a opção, e leem normalmente o que chega cifrado.
- Resposta a mensagem (XEP-0461, com o mesmo fallback do Dino), blocos de código com realce,
  links clicáveis.
- **Encaminhar**: seleciona mensagens (texto, código, figurinha) e manda para uma ou mais conversas,
  marcadas "Encaminhada de Fulano". O Spark recebe a etiqueta como primeira linha do texto; arquivo
  não se encaminha.
- Figurinhas (`dinosticker:v1`): coleção local, adicionar por arquivo, arrastar ou colar, salvar
  figurinha recebida. As grandes (acima de ~570 KB, até 10 MB) vão em pedaços pelo PubSub do
  servidor (`dinosticker:v2`), que só o Fagulha lê por enquanto.
- Efeitos `/attention` (traz a janela para frente, mesmo minimizada), `/party` e `/space`.
- Alertas do servidor (mensagens `headline`) em banner e notificação.
- Mensagem em massa (XEP-0033): separa sozinho quem recebe cifrado de quem recebe aberto.
- Presença manual (disponível, ausente, ocupado) e **ausente automático depois de um tempo sem
  usar o computador** (2 minutos por padrão, ajustável em Configurações, ou nunca), inclusive com o
  app minimizado.
- Bandeja do sistema: fechar a janela não desconecta.

## Rodando

Pré-requisitos: Bun, Rust (1.92+), e no Linux o `webkit2gtk-4.1` de desenvolvimento.

```bash
bun install
bun run tauri dev        # app desktop
bun run dev              # só a interface no navegador (sem ociosidade do sistema nem cofre)
```

Build:

```bash
bun run tauri build      # Linux: deb, rpm, AppImage
bun run tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc   # Windows (NSIS)
```

## Servidor

| Item     | Valor padrão              |
| -------- | ------------------------- |
| Endereço | `ws://192.0.2.20:7070/ws/` |
| Domínio  | `example.com`  |

Os dois podem ser trocados na tela de login, em **Servidor**.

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
src-tauri/       casca Rust: ociosidade do sistema, cofre de senhas, bandeja
sidecar/         WhatsApp e Telegram em Go (processo separado, dados só locais)
docs/            protocolo do sidecar e logo de referência
```

## WhatsApp e Telegram

Os botões ficam escondidos na barra lateral: **Ctrl+B** mostra e esconde. WhatsApp e Telegram são
só para os usuários da lista restrita (`@core/access/privilegedUsers`); para os demais não aparecem nem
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
