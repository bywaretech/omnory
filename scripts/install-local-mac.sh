#!/usr/bin/env bash
# Gera o Omnory.app, assina e instala em /Applications para testar.
# Não notariza nem publica nada. Assinar com um certificado "Developer ID" mantém as permissões do
# macOS entre builds; sem certificado cai para assinatura ad-hoc (as permissões
# precisam ser dadas de novo a cada build).
# Use: scripts/install-local-mac.sh   (APPLE_SIGNING_IDENTITY="..." para escolher o certificado)
set -euo pipefail
cd "$(dirname "$0")/.."

identity=${APPLE_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -1)}
identity=${identity:--}

pkill -x Omnory 2>/dev/null || true
pnpm --filter @omnory/desktop tauri build --bundles app

app=target/release/bundle/macos/Omnory.app
rm -rf /Applications/Omnory.app
cp -R "$app" /Applications/Omnory.app
xattr -dr com.apple.quarantine /Applications/Omnory.app
codesign --force --deep --options runtime --timestamp=none -s "$identity" \
  --identifier app.omnory.desktop \
  --entitlements apps/desktop/src-tauri/Entitlements.plist /Applications/Omnory.app
echo "Instalado: /Applications/Omnory.app (assinatura: ${identity/#-/ad-hoc})"
open /Applications/Omnory.app
