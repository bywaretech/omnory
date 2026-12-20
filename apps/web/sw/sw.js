const CACHE = '__CACHE_VERSION__';
const PRECACHE = __PRECACHE__;

const wasm = (bytes) => {
  try {
    return WebAssembly.validate(new Uint8Array(bytes));
  } catch {
    return false;
  }
};

function ocrCore() {
  const head = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10];
  if (wasm([...head, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11]))
    return 'relaxedsimd-lstm';
  if (wasm([...head, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])) return 'simd-lstm';
  return 'lstm';
}

function installList() {
  const core = `/ocr/core/tesseract-core-${ocrCore()}.wasm.js`;
  return PRECACHE.filter((url) => !url.startsWith('/ocr/core/') || url === core);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(installList().map((url) => cache.add(new Request(url, { cache: 'reload' })))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('omnory-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          if (response.ok) caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || Response.error())),
    );
    return;
  }
  if (url.pathname.startsWith('/semantic/')) {
    event.respondWith(
      caches.open('semantic-assets-v1').then((cache) =>
        cache.match(request).then(
          (cached) =>
            cached ||
            fetch(request).then((response) => {
              if (response.ok && request.method === 'GET' && !request.headers.has('range'))
                cache.put(request, response.clone());
              return response;
            }),
        ),
      ),
    );
    return;
  }
  if (!PRECACHE.includes(url.pathname)) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(request, { ignoreVary: true }))
      .then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (
              response.ok &&
              (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/ocr/'))
            ) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
  );
});
