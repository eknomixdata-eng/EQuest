const CACHE_NAME = 'eknomix-erp-v1';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/app.js',
  './js/firebase-config.js',
  './js/db/indexeddb.js',
  './js/db/sync.js',
  './js/core/accounting-engine.js',
  './js/core/numbering.js',
  './js/core/seed-data.js',
  './js/modules/dashboard.js',
  './js/modules/chart-of-accounts.js',
  './js/modules/masters.js',
  './js/modules/sales-invoice.js',
  './js/modules/reports.js'
];

// Install: pre-cache the app shell so the app boots with no network at all.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

// Activate: drop old caches on version bump.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Fetch: cache-first for app shell assets, network-first for everything else
// (Firestore/API calls are never intercepted here — the SDK manages those).
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});

// Background Sync: wakes up the sync queue flush when connectivity returns.
self.addEventListener('sync', (event) => {
  if (event.tag === 'eknomix-sync-queue') {
    event.waitUntil(
      self.clients.matchAll().then((clients) => {
        clients.forEach((client) => client.postMessage({ type: 'FLUSH_SYNC_QUEUE' }));
      })
    );
  }
});

// Push notifications (invoice due, document expiry, payroll reminders, etc.)
self.addEventListener('push', (event) => {
  let payload = { title: 'Eknomix ERP', body: 'You have a new notification.' };
  try { payload = event.data ? event.data.json() : payload; } catch (e) { /* plain text fallback */ }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: 'assets/icons/icon-192.png',
      badge: 'assets/icons/icon-192.png',
      data: payload.data || {}
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './index.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((clients) => {
      const existing = clients.find((c) => c.url.includes(target));
      if (existing) return existing.focus();
      return self.clients.openWindow(target);
    })
  );
});
