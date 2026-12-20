import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const env = process.env;
const overlay = {};

if (env.VITE_OMNORY_API_URL) {
  const url = new URL(env.VITE_OMNORY_API_URL);
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    throw new Error('VITE_OMNORY_API_URL must be https (or http on loopback)');
  const base = JSON.parse(readFileSync(join(here, 'src-tauri/tauri.conf.json'), 'utf8'));
  const csp = { ...base.app.security.csp };
  csp['connect-src'] = `${csp['connect-src']} ${url.origin} ${url.origin.replace(/^http/, 'ws')}`;
  overlay.app = { security: { csp } };
  console.log(`desktop API origin: ${url.origin}`);
}

const modelsUrl = env.VITE_OMNORY_MODELS_URL?.trim();
if (modelsUrl) {
  const origin = new URL(modelsUrl);
  if (origin.protocol !== 'https:') throw new Error('VITE_OMNORY_MODELS_URL must be https');
  const base = JSON.parse(readFileSync(join(here, 'src-tauri/tauri.conf.json'), 'utf8'));
  const csp = { ...(overlay.app?.security?.csp ?? base.app.security.csp) };
  csp['connect-src'] = `${csp['connect-src']} ${origin.origin}`;
  overlay.app = { security: { csp } };
  console.log(`desktop models: ${origin.origin}`);
}

const pubkey = env.TAURI_UPDATER_PUBKEY?.trim();
if (pubkey && env.TAURI_SIGNING_PRIVATE_KEY) {
  const endpoint =
    env.OMNORY_UPDATER_URL ||
    (env.GITHUB_REPOSITORY
      ? `https://github.com/${env.GITHUB_REPOSITORY}/releases/latest/download/latest.json`
      : '');
  if (!endpoint.startsWith('https://')) throw new Error('Updater endpoint must be https');
  overlay.bundle = { ...overlay.bundle, createUpdaterArtifacts: true };
  overlay.plugins = {
    updater: { pubkey, endpoints: [endpoint], windows: { installMode: 'passive' } },
  };
  console.log(`desktop updater: ${endpoint}`);
}

const thumbprint = env.WINDOWS_CERTIFICATE_THUMBPRINT?.trim();
if (thumbprint && process.platform === 'win32') {
  if (!/^[0-9A-Fa-f]{40}$/.test(thumbprint)) throw new Error('Invalid certificate thumbprint');
  overlay.bundle = {
    ...overlay.bundle,
    windows: {
      certificateThumbprint: thumbprint,
      digestAlgorithm: 'sha256',
      timestampUrl: env.WINDOWS_TIMESTAMP_URL || 'http://timestamp.digicert.com',
    },
  };
  console.log('desktop windows signing: enabled');
}

if (Object.keys(overlay).length > 0 && (args[0] === 'build' || args[0] === 'dev')) {
  const file = join(mkdtempSync(join(tmpdir(), 'omnory-tauri-')), 'release.conf.json');
  writeFileSync(file, JSON.stringify(overlay));
  args.splice(1, 0, '--config', file);
}

const result = spawnSync('tauri', args, {
  cwd: here,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
