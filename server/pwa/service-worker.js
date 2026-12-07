/**
 * Service worker do Argos: guarda a interface no aparelho.
 *
 * É ele que faz o Argos abrir mesmo sem internet e carregar rápido numa
 * conexão fraca. O servidor serve este arquivo em /sw.js com uma linha a
 * mais no começo (veja ../pwa.js):
 *
 *   const BUILD = { version: '…', files: ['/', '/css/style.css', …] };
 *
 * Regras:
 * - Só a interface (HTML, CSS, JS, imagens) fica guardada. Dados da conta
 *   (/api/…) sempre vão ao servidor; as cópias offline das notas e conversas
 *   ficam com o próprio app (js/local-copy.js).
 * - Cada publicação nova muda BUILD.version. O navegador percebe que /sw.js
 *   mudou, baixa a versão nova e o app oferece "nova versão · atualizar".
 *   Nada troca sozinho no meio do uso.
 */
/* global BUILD */

const CACHE = `argos-${BUILD.version}`;

self.addEventListener('install', (event) => {
  // "reload": ignora o cache HTTP para não guardar um arquivo velho.
  const requests = BUILD.files.map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('argos-') && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

// O app pede para a versão nova assumir quando a pessoa clica em "atualizar".
self.addEventListener('message', (event) => {
  if (event.data === 'atualizar') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Qualquer página abre o app (o resto do caminho fica no "#" do endereço).
  const key = request.mode === 'navigate' ? '/' : url.pathname;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(key))
      .then((cached) => cached ?? fetch(request)),
  );
});
