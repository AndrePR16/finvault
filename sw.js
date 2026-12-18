// ============================================================================
// FinVault · Service worker: la app abre aunque no haya internet
//  - Archivos de la app (HTML, CSS, JS): primero red; sin red, la copia guardada.
//  - Librerías de CDN (Supabase, Chart.js, SheetJS): la copia guardada primero.
//  - Datos de Supabase: nunca se guardan aquí (siempre van a la red).
// Al cambiar la lista de archivos, sube el número de VERSION.
// ============================================================================
const VERSION = 'fv-2026121806p';
const APP = [
  './',
  './index.html',
  './manifest.json',
  './assets/css/tailwind.css',
  './assets/css/styles.css',
  './assets/js/i18n.js',
  './assets/js/config.js',
  './assets/js/app.js',
  './assets/img/icon-192.png',
  './assets/img/badge-96.png'
];
const CDN = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
  'https://cdn.jsdelivr.net/npm/chart.js',
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // Si algún archivo falla (por ejemplo sin red), no se bloquea la instalación
    await Promise.all([...APP, ...CDN].map(url => cache.add(url).catch(() => null)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter(k => k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Datos y sesión de Supabase: siempre en línea, sin caché
  if (url.hostname.endsWith('supabase.co')) return;

  // Librerías de CDN: caché primero
  if (url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const guardado = await cache.match(req, { ignoreSearch: false });
      if (guardado) return guardado;
      const resp = await fetch(req);
      if (resp.ok || resp.type === 'opaque') cache.put(req, resp.clone());
      return resp;
    })());
    return;
  }

  // Archivos propios de la app: red primero, copia guardada si no hay internet
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const resp = await fetch(req);
        if (resp.ok) cache.put(req, resp.clone());
        return resp;
      } catch (e) {
        const guardado = await cache.match(req, { ignoreSearch: true });
        if (guardado) return guardado;
        if (req.mode === 'navigate') {
          const inicio = await cache.match('./index.html');
          if (inicio) return inicio;
        }
        throw e;
      }
    })());
  }
});

// --- Avisos de pagos (notificaciones push) ---
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'FinVault', {
    body: d.body || '',
    icon: './assets/img/icon-192.png',
    badge: './assets/img/badge-96.png',
    tag: d.tag || 'fv-aviso',
    renotify: true,
    data: { url: d.url || './index.html' }
  }));
});

// Al tocar el aviso: abre FinVault (o lo trae al frente si ya estaba abierto)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destino = new URL(event.notification.data?.url || './index.html', self.registration.scope).href;
  event.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of ventanas) {
      if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
        await c.focus();
        c.postMessage({ tipo: 'fv-abrir-modulo', modulo: 'resumen' });
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(destino);
  })());
});
