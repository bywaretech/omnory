<div align="center">

<img src="branding/icons/macos/AppIcon256.png" alt="" width="96" height="96" />

# Omnory

**Keep without organizing. Find without remembering where. Transform without leaving your space.**

A local-first infinite canvas for notes, files, code and images. Works offline, needs no account, and keeps your data on your device.

**English** · [Português](README.pt-BR.md) · [Español](README.es.md)

[![CI](https://github.com/bywaretech/omnory/actions/workflows/ci.yml/badge.svg)](https://github.com/bywaretech/omnory/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

</div>

![Omnory canvas](docs/screenshots/canvas.png)

| Local search with OCR                                 | Gallery view                                  | Export                                 |
| ----------------------------------------------------- | --------------------------------------------- | -------------------------------------- |
| ![Local search with OCR](docs/screenshots/search.png) | ![Gallery view](docs/screenshots/gallery.png) | ![Export](docs/screenshots/export.png) |

| Dark theme                                      | Command palette                                   | Password vault                                |
| ----------------------------------------------- | ------------------------------------------------- | --------------------------------------------- |
| ![Dark theme](docs/screenshots/canvas-dark.png) | ![Command palette](docs/screenshots/commands.png) | ![Password vault](docs/screenshots/vault.png) |

## Why Omnory

- **Local-first.** Everything is saved on your device first. No account, no folders and no network are required to start.
- **Every feature is free.** Meaning-based search, visual search, OCR, version history, exports, templates and mini-apps all run on your device, for everyone.
- **Private by design.** Optional password vault (XChaCha20-Poly1305 + Argon2id). In local mode no content ever leaves the device.
- **Optional end-to-end encrypted sync.** Use the hosted service or run your own server. The server only ever sees ciphertext.
- **One codebase.** Web/PWA and desktop (macOS, Windows, Linux via Tauri 2).

## Features

| Capture and edit                                                       | Find                                                           | Transform and export                                     |
| ---------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- |
| Rich text, code (CodeMirror), tables, checklists, drawings, connectors | Local full-text search (BM25) with filters and highlights      | PDF, Markdown, Word, PNG/SVG, JSON, CSV, ZIP             |
| Paste anything: links, code, CSV, Markdown, HTML, images, files        | Local OCR for images and scanned PDFs (Tesseract, WASM)        | Local transforms with side-by-side preview               |
| PDF reader, audio/video player, JSON/XML/YAML trees                    | Meaning-based and visual search with on-device models          | Image resize, crop and format conversion                 |
| Multiple workspaces, templates, organizer, mini-apps                   | Saved searches as live collections; list, gallery and timeline | `.omnory` backups with checksums and optional encryption |

## Download

Desktop installers for the latest release (works offline, no account needed):

| Platform                      | Download                                                                                                                                                                                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS (Apple silicon + Intel) | [Omnory-macOS.dmg](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-macOS.dmg)                                                                                                                                                                                |
| Windows                       | [Omnory-Windows-setup.exe](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Windows-setup.exe)                                                                                                                                                                |
| Linux                         | [AppImage](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.AppImage) · [.deb](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.deb) · [.rpm](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.rpm) |

All versions: [Releases](https://github.com/bywaretech/omnory/releases).

## Getting started

Requirements: Node.js 22.12+ and pnpm (the version is pinned in `package.json`; `corepack enable` picks it up). For the desktop app you also need Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). Docker is only needed for the sync server and its tests.

```bash
git clone https://github.com/bywaretech/omnory.git
cd omnory
pnpm install
pnpm dev                 # web app at http://localhost:5173
```

Optional:

```bash
pnpm models:fetch --yes  # download the on-device search models (~390 MB, SHA-256 checked)
pnpm desktop:dev         # desktop app (Tauri)
```

### Sync server (optional)

```bash
pnpm services:up         # Postgres, Valkey and S3 (SeaweedFS) in Docker
OMNORY_DATABASE_URL=postgres://omnory:omnory@127.0.0.1:55432/omnory \
OMNORY_MAIL=memory OMNORY_DEV_ROUTES=1 OMNORY_BILLING=fake pnpm api:dev
pnpm dev                 # the web app proxies /api to the local server
```

## Self-hosting

`deploy/compose.yml` runs the web app, the API, Postgres, Valkey, backups and TLS (Caddy) on one machine:

```bash
cp deploy/.env.example deploy/.env   # fill in the secrets; set OMNORY_PLANS=off for no limits or billing
docker compose -f deploy/compose.yml up -d --build
```

With `OMNORY_PLANS=off` every account on your instance has no practical limits and billing is disabled. See [docs/operations.md](docs/operations.md) for backups, monitoring, secret rotation and desktop builds that point at your server. Build-time variables for the apps are listed in [.env.example](.env.example).

## Plans on the hosted service

All on-device features are free and stay free. Paid plans on the hosted service only cover what runs on the server and costs storage: encrypted sync, more devices, larger files, longer retention and sharing.

## Architecture

```
apps/
  web/          React + Vite (PWA): UI and browser adapters
  desktop/      Tauri 2 shell: window, narrow IPC, opt-in global capture
  api/          optional server: accounts, plans, billing and the E2EE relay (Postgres + S3)
packages/
  domain/       IDs, discriminated types, Zod schemas, typed errors
  application/  transactional store, undo/redo, commands, ports
  workspace/    camera, R-tree, collision-free layout, snapping, connectors
  search/       inverted index, Unicode normalization, ranking
  transform/    Markdown, CSV, PDF, SVG, ZIP, backups
  storage/      IndexedDB, codecs, validation, quarantine
  crypto/       AEAD, Argon2id, keyring, recovery
  sync/         encrypted envelopes, transport, conflicts, pairing
  editors/ ui/ platform/ api-client/ test-fixtures/
crates/
  file-jobs/    atomic writes and file name sanitization (Rust)
```

Dependencies flow `UI → application → domain`; core packages never import React, Tauri or IndexedDB (enforced by lint). The threat model is in [docs/threat-model.md](docs/threat-model.md).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) first. Report security issues privately as described in [SECURITY.md](SECURITY.md), never in public issues.

## License

Copyright © 2026 Byware.

Omnory is free software under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a network service, you must offer its source code to its users.

### Trademark

The license covers the code, not the name. “Omnory” and the Omnory logo are trademarks of Byware. Forks are welcome, but must use a different name and logo and must not suggest they are the official Omnory.
