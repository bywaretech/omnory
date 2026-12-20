# Ícones do Omnory

Fonte única dos ícones do app. Os arquivos das plataformas são cópias geradas a partir desta pasta; não edite os ícones dentro de `apps/`.

Para trocar o ícone, substitua o conteúdo desta pasta mantendo os mesmos nomes e rode:

```sh
pnpm icons
```

## Mapa

| Origem                          | Destino                                                                  | Uso                                                 |
| ------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------- |
| `web/favicon.ico`               | `apps/web/public/favicon.ico`                                            | Aba do navegador (16 e 32 px)                       |
| `web/icon-*.png`                | `apps/web/public/`                                                       | PWA instalada, atalhos do manifesto                 |
| `web/*-maskable`                | `apps/web/public/`                                                       | Android/Chrome com recorte adaptativo (zona segura) |
| `web/apple-touch-*`             | `apps/web/public/`                                                       | Tela inicial do iOS/iPadOS pelo Safari              |
| `macos/AppIcon.icns`            | `apps/desktop/src-tauri/icons/icon.icns`                                 | App macOS (Dock, Finder)                            |
| `macos/AppIcon*.png`            | `apps/desktop/src-tauri/icons/{32x32,64x64,128x128,128x128@2x,icon}.png` | Linux (hicolor 32–512 px) e janela                  |
| `web/icon-512.png`              | `icon.ico`, `Square*Logo.png`, `StoreLogo.png` (via `tauri icon`)        | Windows e Microsoft Store                           |
| `ios/`                          | `src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/`                | App iOS/iPadOS (Tauri mobile)                       |
| `android/res/`                  | `src-tauri/gen/android/app/src/main/res/`                                | App Android: adaptativo, monocromático e legado     |
| `android/play_store_512.png`    | Play Console                                                             | Listagem da Play Store                              |
| `ios/AppIcon~ios-marketing.png` | App Store Connect (1024 px)                                              | Listagem da App Store                               |

Os destinos mobile só são preenchidos depois de `pnpm tauri ios init` / `pnpm tauri android init`; rode `pnpm icons` em seguida.

A arte do macOS já inclui a margem e o formato do sistema, por isso também serve ao Linux. Windows usa a versão sem margem (`web/icon-512.png`), como o sistema espera.
