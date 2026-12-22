<div align="center">

<img src="branding/icons/macos/AppIcon256.png" alt="" width="96" height="96" />

# Omnory

**Guarda sin organizar. Encuentra sin recordar dónde. Transforma sin salir de tu espacio.**

Un lienzo infinito local-first para notas, archivos, código e imágenes. Funciona sin conexión, no requiere cuenta y mantiene tus datos en tu dispositivo.

[English](README.md) · [Português](README.pt-BR.md) · **Español**

[![CI](https://github.com/bywaretech/omnory/actions/workflows/ci.yml/badge.svg)](https://github.com/bywaretech/omnory/actions/workflows/ci.yml)
[![Licencia: AGPL-3.0](https://img.shields.io/badge/licencia-AGPL--3.0-blue.svg)](LICENSE)

</div>

![Lienzo de Omnory](docs/screenshots/canvas.png)

| Búsqueda local con OCR                                 | Galería                                  | Exportación                                 |
| ------------------------------------------------------ | ---------------------------------------- | ------------------------------------------- |
| ![Búsqueda local con OCR](docs/screenshots/search.png) | ![Galería](docs/screenshots/gallery.png) | ![Exportación](docs/screenshots/export.png) |

| Tema oscuro                                      | Paleta de comandos                                   | Bóveda con contraseña                                |
| ------------------------------------------------ | ---------------------------------------------------- | ---------------------------------------------------- |
| ![Tema oscuro](docs/screenshots/canvas-dark.png) | ![Paleta de comandos](docs/screenshots/commands.png) | ![Bóveda con contraseña](docs/screenshots/vault.png) |

## Por qué Omnory

- **Local-first.** Todo se guarda primero en tu dispositivo. No necesitas cuenta, carpetas ni internet para empezar.
- **Todas las funciones son gratis.** La búsqueda por significado, la búsqueda visual, el OCR, el historial de versiones, las exportaciones, las plantillas y las mini-apps funcionan en tu dispositivo, para todos.
- **Privado por diseño.** Bóveda opcional con contraseña (XChaCha20-Poly1305 + Argon2id). En modo local ningún contenido sale del dispositivo.
- **Sincronización opcional, cifrada de extremo a extremo.** Usa el servicio alojado o ejecuta tu propio servidor. El servidor solo ve datos cifrados.
- **Un solo código.** Web/PWA y escritorio (macOS, Windows y Linux con Tauri 2).

## Funciones

| Capturar y editar                                                       | Encontrar                                                               | Transformar y exportar                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| Texto enriquecido, código (CodeMirror), tablas, listas, dibujo, flechas | Búsqueda local de texto completo (BM25) con filtros y resaltado         | PDF, Markdown, Word, PNG/SVG, JSON, CSV, ZIP                  |
| Pega cualquier cosa: enlaces, código, CSV, Markdown, HTML, imágenes     | OCR local en imágenes y PDF escaneados (Tesseract, WASM)                | Transformaciones locales con vista previa lado a lado         |
| Lector de PDF, reproductor de audio y video, árboles JSON/XML/YAML      | Búsqueda por significado y visual con modelos en el propio equipo       | Redimensionar, recortar y convertir imágenes                  |
| Varios espacios de trabajo, plantillas, organizador, mini-apps          | Búsquedas guardadas como colecciones vivas; lista, galería y cronología | Copias `.omnory` con sumas de verificación y cifrado opcional |

## Descargar

Instaladores de escritorio de la última versión (funciona sin conexión, sin cuenta):

| Plataforma                    | Descarga                                                                                                                                                                                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS (Apple silicon + Intel) | [Omnory-macOS.dmg](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-macOS.dmg)                                                                                                                                                                                |
| Windows                       | [Omnory-Windows-setup.exe](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Windows-setup.exe)                                                                                                                                                                |
| Linux                         | [AppImage](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.AppImage) · [.deb](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.deb) · [.rpm](https://github.com/bywaretech/omnory/releases/latest/download/Omnory-Linux.rpm) |

Todas las versiones: [Releases](https://github.com/bywaretech/omnory/releases).

## Primeros pasos

Requisitos: Node.js 22.12+ y pnpm (la versión está fijada en `package.json`; `corepack enable` la usa). Para la app de escritorio también necesitas Rust y los [requisitos de Tauri](https://v2.tauri.app/start/prerequisites/). Docker solo hace falta para el servidor de sincronización y sus pruebas.

```bash
git clone https://github.com/bywaretech/omnory.git
cd omnory
pnpm install
pnpm dev                 # app web en http://localhost:5173
```

Opcional:

```bash
pnpm models:fetch --yes  # descarga los modelos de búsqueda locales (~390 MB, con SHA-256 verificado)
pnpm desktop:dev         # app de escritorio (Tauri)
```

### Servidor de sincronización (opcional)

```bash
pnpm services:up         # Postgres, Valkey y S3 (SeaweedFS) en Docker
OMNORY_DATABASE_URL=postgres://omnory:omnory@127.0.0.1:55432/omnory \
OMNORY_MAIL=memory OMNORY_DEV_ROUTES=1 OMNORY_BILLING=fake pnpm api:dev
pnpm dev                 # la app web redirige /api al servidor local
```

## Alojar tu propia instancia

`deploy/compose.yml` ejecuta la app web, la API, Postgres, Valkey, copias de seguridad y TLS (Caddy) en una sola máquina:

```bash
cp deploy/.env.example deploy/.env   # completa los secretos; OMNORY_PLANS=off desactiva límites y cobros
docker compose -f deploy/compose.yml up -d --build
```

Con `OMNORY_PLANS=off`, todas las cuentas de tu instancia quedan sin límites prácticos y el cobro se desactiva. Las copias de seguridad, el monitoreo, la rotación de secretos y las compilaciones de escritorio que apuntan a tu servidor están en [docs/operations.md](docs/operations.md) (en portugués). Las variables de compilación de las apps están en [.env.example](.env.example).

## Planes del servicio alojado

Todas las funciones que se ejecutan en el dispositivo son gratis y lo seguirán siendo. Los planes de pago del servicio alojado solo cubren lo que corre en el servidor y ocupa almacenamiento: sincronización cifrada, más dispositivos, archivos más grandes, mayor retención y compartir.

## Arquitectura

```
apps/
  web/          React + Vite (PWA): interfaz y adaptadores del navegador
  desktop/      Tauri 2: ventana, IPC acotado, captura global opcional
  api/          servidor opcional: cuentas, planes, cobros y relay E2EE (Postgres + S3)
packages/
  domain/       IDs, tipos discriminados, esquemas Zod, errores tipados
  application/  store transaccional, deshacer/rehacer, comandos, puertos
  workspace/    cámara, R-tree, diseño sin colisiones, ajuste, conectores
  search/       índice invertido, normalización Unicode, ranking
  transform/    Markdown, CSV, PDF, SVG, ZIP, copias de seguridad
  storage/      IndexedDB, códecs, validación, cuarentena
  crypto/       AEAD, Argon2id, llavero, recuperación
  sync/         sobres cifrados, transporte, conflictos, emparejamiento
  editors/ ui/ platform/ api-client/ test-fixtures/
crates/
  file-jobs/    escritura atómica y saneamiento de nombres (Rust)
```

Las dependencias siguen `UI → application → domain`; los paquetes del núcleo nunca importan React, Tauri ni IndexedDB (regla de lint). El modelo de amenazas está en [docs/threat-model.md](docs/threat-model.md).

## Contribuir

Las contribuciones son bienvenidas. Lee primero [CONTRIBUTING.md](CONTRIBUTING.md) y el [Código de Conducta](CODE_OF_CONDUCT.md). Reporta los problemas de seguridad en privado, como explica [SECURITY.md](SECURITY.md), nunca en issues públicos.

## Licencia

Copyright © 2026 Byware.

Omnory es software libre bajo la [GNU Affero General Public License v3.0](LICENSE). Si ofreces una versión modificada como servicio en red, debes poner su código fuente a disposición de sus usuarios.

### Marca

La licencia cubre el código, no el nombre. “Omnory” y el logo de Omnory son marcas de Byware. Los forks son bienvenidos, pero deben usar otro nombre y otro logo y no pueden dar a entender que son el Omnory oficial.
