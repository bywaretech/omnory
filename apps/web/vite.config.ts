import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version?: string;
};
const version = pkg.version ?? '0.1.0';
const fromTransformers = createRequire(
  createRequire(import.meta.url).resolve('@huggingface/transformers'),
);
const ORT_EXTERN_WASM = join(
  dirname(fromTransformers.resolve('onnxruntime-web')),
  'ort.webgpu.min.mjs',
);

function apiOrigin(raw: string | undefined): string {
  if (!raw) return '';
  const url = new URL(raw);
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    throw new Error('VITE_OMNORY_API_URL must be https (or http on loopback)');
  return ` ${url.origin} ${url.origin.replace(/^http/, 'ws')}`;
}
function modelsOrigin(raw: string | undefined): string {
  if (!raw) return '';
  const url = new URL(raw);
  if (url.protocol !== 'https:') throw new Error('VITE_OMNORY_MODELS_URL must be https');
  return ` ${url.origin}`;
}
apiOrigin(process.env['VITE_OMNORY_APP_URL']);
const API_ORIGIN = apiOrigin(process.env['VITE_OMNORY_API_URL']);
const MODELS_ORIGIN = modelsOrigin(process.env['VITE_OMNORY_MODELS_URL']);
const API_PROXY = process.env['OMNORY_API_PROXY'] ?? 'http://127.0.0.1:8787';

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  `connect-src 'self' ipc: http://ipc.localhost${API_ORIGIN}${MODELS_ORIGIN}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  'frame-src https://www.youtube-nocookie.com https://player.vimeo.com https://www.loom.com https://embed.figma.com https://codepen.io',
  "require-trusted-types-for 'script'",
  'trusted-types default dompurify',
].join('; ');

const HEADER_POLICY = CONTENT_SECURITY_POLICY.split('; ')
  .filter((d) => !d.startsWith('require-trusted-types-for') && !d.startsWith('trusted-types'))
  .join('; ');

const SECURITY_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
  'Content-Security-Policy': `${HEADER_POLICY}; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function securityPolicy(): Plugin {
  return {
    name: 'omnory-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
        injectTo: 'head-prepend',
      },
    ],
  };
}

function structureParserNotices(): Plugin {
  return {
    name: 'omnory-structure-parser-notices',
    apply: 'build',
    generateBundle() {
      const notices = [
        ['sax', '../../packages/transform/node_modules/sax/LICENSE.md'],
        ['yaml', '../../packages/transform/node_modules/yaml/LICENSE'],
      ]
        .map(([name, path]) => `${name}\n${readFileSync(new URL(path!, import.meta.url), 'utf8')}`)
        .join('\n\n');
      this.emitFile({ type: 'asset', fileName: 'structure-parser-notices.txt', source: notices });
    },
  };
}

function serviceWorker(): Plugin {
  return {
    name: 'omnory-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const assets = [
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/legal/third-party.json',
        '/legal/legal.css',
        '/legal/privacidade.html',
        '/legal/termos.html',
        '/legal/privacy.html',
        '/legal/terms.html',
        '/favicon.ico',
        '/logo.png',
        '/apple-touch-icon.png',
        '/icon-192.png',
        '/icon-512.png',
        '/icon-192-maskable.png',
        '/icon-512-maskable.png',
        ...files.map((f) => `/${f}`),
        ...readdirSync(new URL('./public/ocr', import.meta.url), { recursive: true })
          .map(String)
          .filter((f) => /\.(js|wasm|gz)$/.test(f))
          .map((f) => `/ocr/${f.replaceAll('\\', '/')}`),
      ];
      const unique = [...new Set(assets)];
      const hash = createHash('sha256')
        .update(unique.join('|'))
        .update(readFileSync(new URL('./public/legal/third-party.json', import.meta.url)))
        .digest('hex')
        .slice(0, 12);
      const source = readFileSync(new URL('./sw/sw.js', import.meta.url), 'utf8')
        .replace('__CACHE_VERSION__', `omnory-${version}-${hash}`)
        .replace('__PRECACHE__', JSON.stringify(unique));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/** Desktop: os modelos de busca são baixados sob demanda, então não entram no instalador. */
function omitBundledModels(): Plugin {
  return {
    name: 'omnory-omit-bundled-models',
    apply: 'build',
    closeBundle() {
      if (!process.env['VITE_OMNORY_MODELS_URL']) return;
      rmSync(new URL('./dist/semantic/models', import.meta.url), { recursive: true, force: true });
    },
  };
}

function serveDevOrt(): Plugin {
  return {
    name: 'omnory-serve-dev-ort',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0] ?? '';
        const match = /^\/semantic\/ort\/([a-zA-Z0-9._-]+\.mjs)$/.exec(pathname);
        if (!match) return next();
        try {
          const content = readFileSync(
            new URL(`./public/semantic/ort/${match[1]}`, import.meta.url),
          );
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.end(content);
        } catch {
          next();
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    serveDevOrt(),
    omitBundledModels(),
    securityPolicy(),
    structureParserNotices(),
    serviceWorker(),
  ],
  define: { __APP_VERSION__: JSON.stringify(version) },
  worker: { format: 'es' },
  resolve: { alias: [{ find: /^onnxruntime-web\/webgpu$/, replacement: ORT_EXTERN_WASM }] },
  build: {
    target: 'es2022',
    sourcemap: process.env['OMNORY_SOURCEMAP'] === '1',
    chunkSizeWarningLimit: 900,
    reportCompressedSize: false,
  },
  server: {
    proxy: { '/api': { target: API_PROXY, ws: true } },
    port: 5173,
    strictPort: true,
    headers: { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' },
  },
  preview: {
    proxy: { '/api': { target: API_PROXY, ws: true } },
    port: 4173,
    strictPort: true,
    headers: SECURITY_HEADERS,
  },
  clearScreen: false,
});
