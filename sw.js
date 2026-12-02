/* ================================================================
   Caja · Service Worker
   ----------------------------------------------------------------
   - El shell de la caja (index.html) va SIEMPRE a la red primero: si
     hay internet, la tablet abre la última versión; si no, la copia
     guardada. Así la caja nunca queda en blanco.
   - Íconos y manifest: caché primero (cambian casi nunca).
   - Las llamadas a la API de GitHub NUNCA se cachean: el historial de
     ventas tiene que ser siempre el real.
   - La caja funciona sin internet: el total y el N° de venta vienen
     dentro del QR. Los cobros que no se pudieron subir quedan en una
     cola dentro de la tablet y se suben solos al volver la conexión.
   ================================================================ */
const VERSION = 'caja-v37';

const SHELL = [
  './',
  './index.html',
  './caja.css',
  './caja.js',
  './tenant.js',
  './global.js',
  './manifest.json',
  './pwa.js',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './favicon-32.png',
];

/* ---------- Guardado del shell (nunca se cuelga) ---------- */
async function precache(cache) {
  await Promise.all(SHELL.map(async (u) => {
    try {
      const ctrl = new AbortController();
      const reloj = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 6000);
      const res = await fetch(u, { cache: 'reload', signal: ctrl.signal });
      clearTimeout(reloj);
      if (res && res.ok) await cache.put(u, res);
    } catch (e) {
      /* si un archivo falla o tarda, seguimos: el shell igual se instala */
    }
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(VERSION);
      await precache(cache);
    } catch (e) {
      console.warn('[SW] precarga:', e);
    }
    try { await self.skipWaiting(); } catch (e) {}
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(VERSION);
      await precache(cache);
    } catch (e) {}
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    } catch (e) {}
    try { await self.clients.claim(); } catch (e) {}
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Datos: nunca cachear la API de GitHub
  if (url.hostname === 'api.github.com' || url.hostname.endsWith('githubusercontent.com') || url.hostname.endsWith('supabase.co')) return;

  // Librerías y fuentes por CDN: caché primero (para que el escáner abra sin internet).
  // Incluye el generador de QR, así el "QR de la cajera" se ve aunque no haya internet.
  if (url.hostname.includes('cdnjs.') || url.hostname.includes('unpkg.') ||
      url.hostname.includes('fonts.g') || url.hostname.includes('qrserver.')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => undefined);
        }
        return res;
      }).catch(() => hit))
    );
    return;
  }

  // Navegación y archivos propios de la caja (html/css/js): red primero, caché como respaldo
  const isDocument = req.mode === 'navigate' || url.pathname.endsWith('/') ||
    /\.(html|css|js)$/i.test(url.pathname);
  if (isDocument) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const hit = await caches.match(req);
          if (hit) return hit;
          if (req.mode === 'navigate') {
            return (await caches.match('./index.html')) || Response.error();
          }
          /* Nunca devolver HTML por un CSS/JS: se rompe el parseo */
          const tipo = /\.css$/i.test(url.pathname) ? 'text/css'
            : (/\.js$/i.test(url.pathname) ? 'text/javascript' : 'text/plain');
          return new Response('', { status: 200, headers: { 'Content-Type': tipo } });
        })
    );
    return;
  }

  // Resto (íconos, etc.): caché primero con actualización en segundo plano
  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});

/* La app puede pedir que la versión nueva tome el control ya */
self.addEventListener('message', (event) => {
  if (event.data && (event.data === 'SKIP_WAITING' || (event.data && event.data.type === 'SKIP_WAITING'))) {
    self.skipWaiting();
  }
});
