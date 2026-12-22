<div align="center">

<img src="branding/icons/macos/AppIcon256.png" alt="" width="96" height="96" />

# Omnory

**Guarde sem organizar. Encontre sem lembrar onde guardou. Transforme sem sair do seu espaço.**

Um quadro infinito local-first para notas, arquivos, código e imagens. Funciona offline, não exige conta e mantém seus dados no seu aparelho.

[English](README.md) · **Português** · [Español](README.es.md)

[![CI](https://github.com/bywaretech/omnory/actions/workflows/ci.yml/badge.svg)](https://github.com/bywaretech/omnory/actions/workflows/ci.yml)
[![Licença: AGPL-3.0](https://img.shields.io/badge/licen%C3%A7a-AGPL--3.0-blue.svg)](LICENSE)

</div>

![Quadro do Omnory](docs/screenshots/canvas.png)

| Busca local com OCR                                 | Galeria                                  | Exportação                                 |
| --------------------------------------------------- | ---------------------------------------- | ------------------------------------------ |
| ![Busca local com OCR](docs/screenshots/search.png) | ![Galeria](docs/screenshots/gallery.png) | ![Exportação](docs/screenshots/export.png) |

| Tema escuro                                      | Paleta de comandos                                   | Cofre com senha                                |
| ------------------------------------------------ | ---------------------------------------------------- | ---------------------------------------------- |
| ![Tema escuro](docs/screenshots/canvas-dark.png) | ![Paleta de comandos](docs/screenshots/commands.png) | ![Cofre com senha](docs/screenshots/vault.png) |

## Por que o Omnory

- **Local-first.** Tudo é salvo primeiro no seu aparelho. Não precisa de conta, pastas ou internet para começar.
- **Todos os recursos são grátis.** Busca por significado, busca visual, OCR, histórico de versões, exportações, modelos e mini-apps rodam no seu aparelho, para todo mundo.
- **Privado por padrão.** Cofre opcional com senha (XChaCha20-Poly1305 + Argon2id). No modo local, nenhum conteúdo sai do aparelho.
- **Sincronização opcional, cifrada de ponta a ponta.** Use o serviço hospedado ou rode o seu próprio servidor. O servidor só vê dados cifrados.
- **Um só código.** Web/PWA e desktop (macOS, Windows e Linux com Tauri 2).

## Recursos

| Capturar e editar                                                    | Encontrar                                                          | Transformar e exportar                           |
| -------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------ |
| Texto rico, código (CodeMirror), tabelas, checklists, desenho, setas | Busca local em todo o texto (BM25), com filtros e destaques        | PDF, Markdown, Word, PNG/SVG, JSON, CSV, ZIP     |
| Cole qualquer coisa: links, código, CSV, Markdown, HTML, imagens     | OCR local em imagens e PDFs escaneados (Tesseract, WASM)           | Transformações locais com prévia lado a lado     |
| Leitor de PDF, player de áudio e vídeo, árvores JSON/XML/YAML        | Busca por significado e visual com modelos no próprio aparelho     | Redimensionar, recortar e converter imagens      |
| Vários espaços de trabalho, modelos, Organizador, mini-apps          | Buscas salvas como coleções vivas; lista, galeria e linha do tempo | Backups `.omnory` com checksums e cifra opcional |

## Baixar

Instaladores desktop da versão mais recente (funciona offline, sem conta):

| Plataforma                    | Download                                                                                                                                                                                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS (Apple silicon + Intel) | [Omnory-macOS.dmg](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-macOS.dmg)                                                                                                                                                                                |
| Windows                       | [Omnory-Windows-setup.exe](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Windows-setup.exe)                                                                                                                                                                |
| Linux                         | [AppImage](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.AppImage) · [.deb](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.deb) · [.rpm](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.rpm) |

Todas as versões: [Releases](https://github.com/bywaretech/omnory/releases).

## Começando

Requisitos: Node.js 22.12+ e pnpm (a versão está fixada no `package.json`; `corepack enable` usa a certa). Para o desktop, também Rust e os [pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/). Docker só é necessário para o servidor de sync e os testes dele.

```bash
git clone https://github.com/bywaretech/omnory.git
cd omnory
pnpm install
pnpm dev                 # app web em http://localhost:5173
```

Opcional:

```bash
pnpm models:fetch --yes  # baixa os modelos de busca locais (~390 MB, com SHA-256 conferido)
pnpm desktop:dev         # app desktop (Tauri)
```

### Servidor de sync (opcional)

```bash
pnpm services:up         # Postgres, Valkey e S3 (SeaweedFS) no Docker
OMNORY_DATABASE_URL=postgres://omnory:omnory@127.0.0.1:55432/omnory \
OMNORY_MAIL=memory OMNORY_DEV_ROUTES=1 OMNORY_BILLING=fake pnpm api:dev
pnpm dev                 # o app web repassa /api para o servidor local
```

## Hospedar a sua instância

O `deploy/compose.yml` sobe o app web, a API, Postgres, Valkey, backups e TLS (Caddy) numa máquina só:

```bash
cp deploy/.env.example deploy/.env   # preencha os segredos; OMNORY_PLANS=off desliga limites e cobrança
docker compose -f deploy/compose.yml up -d --build
```

Com `OMNORY_PLANS=off`, todas as contas da sua instância ficam sem limites práticos e a cobrança fica desligada. Backup, monitoramento, rotação de segredos e builds do desktop apontando para o seu servidor estão em [docs/operations.md](docs/operations.md). As variáveis de build dos apps estão em [.env.example](.env.example).

## Planos no serviço hospedado

Todos os recursos que rodam no aparelho são grátis e continuarão grátis. Os planos pagos do serviço hospedado cobrem só o que roda no servidor e ocupa armazenamento: sincronização cifrada, mais aparelhos, arquivos maiores, retenção maior e compartilhamento.

## Arquitetura

```
apps/
  web/          React + Vite (PWA): interface e adaptadores do navegador
  desktop/      Tauri 2: janela, IPC estreito, captura global opcional
  api/          servidor opcional: contas, planos, cobrança e relay E2EE (Postgres + S3)
packages/
  domain/       IDs, tipos discriminados, schemas Zod, erros tipados
  application/  store transacional, desfazer/refazer, comandos, portas
  workspace/    câmera, R-tree, layout sem colisão, snap, conectores
  search/       índice invertido, normalização Unicode, ranking
  transform/    Markdown, CSV, PDF, SVG, ZIP, backups
  storage/      IndexedDB, codecs, validação, quarentena
  crypto/       AEAD, Argon2id, chaveiro, recuperação
  sync/         envelopes cifrados, transporte, conflitos, pareamento
  editors/ ui/ platform/ api-client/ test-fixtures/
crates/
  file-jobs/    escrita atômica e saneamento de nomes (Rust)
```

As dependências seguem `UI → application → domain`; os pacotes de núcleo nunca importam React, Tauri nem IndexedDB (regra de lint). O modelo de ameaças está em [docs/threat-model.md](docs/threat-model.md).

## Contribuindo

Contribuições são bem-vindas. Leia antes o [CONTRIBUTING.md](CONTRIBUTING.md) e o [Código de Conduta](CODE_OF_CONDUCT.md). Falhas de segurança devem ser relatadas em particular, como explica o [SECURITY.md](SECURITY.md), nunca em issues públicas.

## Licença

Copyright © 2026 Byware.

O Omnory é software livre sob a [GNU Affero General Public License v3.0](LICENSE). Se você oferecer uma versão modificada como serviço em rede, precisa disponibilizar o código-fonte dela aos usuários.

### Marca

A licença cobre o código, não o nome. “Omnory” e o logo do Omnory são marcas da Byware. Forks são bem-vindos, mas precisam usar outro nome e outro logo e não podem dar a entender que são o Omnory oficial.
