/* Aldeia Viva — service worker.
   - Navegações: network-first, fallback cache offline.
   - Assets com hash (/assets/*): cache-first (imutáveis).
   - Restantes GET da mesma origem: stale-while-revalidate.
   - /api/* e não-GET: nunca cache.
   - CACHE_URLS: guarda assets já carregados p/ offline após 1.ª visita. */
const CACHE = 'aldeia-viva-v6'
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png']
self.addEventListener('install', (event) => {
  /* Sem skipWaiting: a versão nova fica à espera até o utilizador aceitar
     no pop-up de atualização (mensagem SKIP_WAITING). */
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)))
})
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
  if (event.data && event.data.type === 'CACHE_URLS' && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter((u) => {
      try { const url = new URL(u, self.location.origin); return url.origin === self.location.origin && !url.pathname.startsWith('/api/') && url.pathname !== '/version.json' } catch { return false }
    })
    event.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(urls.map((u) => c.add(u)))))
  }
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/version.json') return
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)) } return res }).catch(() => caches.match('/')))
    return
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.match(event.request).then((hit) => hit || fetch(event.request).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(event.request, copy)) } return res })))
    return
  }
  event.respondWith(caches.match(event.request).then((hit) => {
    const network = fetch(event.request).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(event.request, copy)) } return res }).catch(() => hit)
    return hit || network
  }))
})
/* Notificações locais de eventos especiais (sem servidor push):
   tocar na notificação abre/foca a aldeia no diário. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/#diario'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) { client.navigate(url).catch(() => {}); return client.focus() }
      }
      return self.clients.openWindow(url)
    })
  )
})
