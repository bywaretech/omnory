import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const kit = join(root, 'branding/icons');
const web = join(root, 'apps/web/public');
const tauri = join(root, 'apps/desktop/src-tauri');
const desktop = join(tauri, 'icons');

const copy = (from, to) => copyFileSync(join(kit, from), to);

for (const name of [
  'favicon.ico',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'icon-192-maskable.png',
  'icon-512-maskable.png',
])
  copy(`web/${name}`, join(web, name));

for (const [from, to] of [
  ['AppIcon.icns', 'icon.icns'],
  ['AppIcon32.png', '32x32.png'],
  ['AppIcon64.png', '64x64.png'],
  ['AppIcon128.png', '128x128.png'],
  ['AppIcon256.png', '128x128@2x.png'],
  ['AppIcon512.png', 'icon.png'],
])
  copy(`macos/${from}`, join(desktop, to));

const scratch = mkdtempSync(join(tmpdir(), 'omnory-icons-'));
try {
  const result = spawnSync(
    'pnpm',
    ['exec', 'tauri', 'icon', join(kit, 'web/icon-512.png'), '-o', scratch],
    { cwd: join(root, 'apps/desktop'), stdio: 'inherit' },
  );
  if (result.status !== 0) throw new Error('tauri icon failed');
  for (const name of [
    'icon.ico',
    'StoreLogo.png',
    ...[30, 44, 71, 89, 107, 142, 150, 284, 310].map((size) => `Square${size}x${size}Logo.png`),
  ])
    copyFileSync(join(scratch, name), join(desktop, name));
  copyFileSync(join(scratch, '128x128.png'), join(web, 'logo.png'));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const appleSet = join(tauri, 'gen/apple/Assets.xcassets/AppIcon.appiconset');
if (existsSync(appleSet)) cpSync(join(kit, 'ios'), appleSet, { recursive: true });
const androidRes = join(tauri, 'gen/android/app/src/main/res');
if (existsSync(androidRes)) cpSync(join(kit, 'android/res'), androidRes, { recursive: true });

console.log('icons synced');
