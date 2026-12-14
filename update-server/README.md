# fagulha-updates

Servidor de atualização do Fagulha: entrega o `latest.json` e os instaladores para o updater do
Tauri na rede interna e recebe o upload do GitHub Actions.

| Rota          | O que faz                                                               |
| ------------- | ----------------------------------------------------------------------- |
| `GET /<nome>` | Arquivo da pasta. `latest.json` sem cache; instaladores com cache longo |
| `PUT /<nome>` | Grava o corpo como `<nome>`. Exige `Authorization: Bearer <UPLOAD_KEY>` |
| `GET /health` | `ok`                                                                    |

Pela rota pública (`https://updates.example.com`, túnel do Cloudflare) só o
upload funciona: pedido com `cf-connecting-ip` não baixa nada. O app baixa pela rede interna.

Nome só de arquivo simples (sem barra, sem `..`, sem ponto no começo). O upload grava num
temporário e troca de uma vez.

## Variáveis

| Variável     | Padrão  | Uso                                         |
| ------------ | ------- | ------------------------------------------- |
| `UPLOAD_KEY` | vazio   | Chave do upload. Vazia: só serve, não grava |
| `DATA_DIR`   | `/data` | Pasta dos arquivos                          |
| `PORT`       | `8080`  | Porta dentro do container                   |

## Onde roda

192.0.2.8, porta 44412, em `/srv/fagulha-updates` (`compose.yaml`, `.env` com a `UPLOAD_KEY`,
`data/`). Atualizar o servidor:

```bash
docker build -f update-server/Dockerfile -t fagulha-updates .
docker save fagulha-updates:latest | gzip | ssh root@192.0.2.8 'gunzip | docker load'
ssh root@192.0.2.8 'cd /srv/fagulha-updates && docker compose up -d'
```

## latest.json

`bun update-server/src/cli/buildManifest.ts <pasta>` lê os instaladores e os `.sig` da pasta, a
versão do `package.json` e o endereço do endpoint em `src-tauri/tauri.conf.json`, e grava o
`latest.json` na mesma pasta. Chaves: `linux-x86_64-rpm`, `windows-x86_64-nsis` e
`windows-x86_64`.
