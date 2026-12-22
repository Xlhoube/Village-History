/* Aldeia Viva — service worker.
   - Navegações: network-first, fallback cache offline.
   - Assets com hash (/assets/*): cache-first (imutáveis).
   - Restantes GET da mesma origem: stale-while-revalidate.
   - /api/* e não-GET: nunca cache.
   - CACHE_URLS: guarda assets já carregados p/ offline após 1.ª visita. */
const CACHE = 'aldeia-viva-v7'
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
  /* Godot fora do SW: filenames fixos (index.wasm/pck/js) mudam a cada
     deploy — servir uma mistura de versões em cache impedia o arranque. */
  if (url.pathname.startsWith('/godot/') || url.pathname === '/godot') return
  if (event.request.mode === 'navigate') {
    const isShell = url.pathname === '/' || url.pathname === '/index.html'
    event.respondWith(fetch(event.request).then((res) => { if (res.ok && isShell) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)) } return res }).catch(() => isShell ? caches.match('/') : Response.error()))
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
/* Web Push de servidor (VAPID): eventos especiais e propostas de outras
   aldeias chegam mesmo com a app fechada. O payload traz título/corpo/
   tag/url; a tag é a mesma das notificações locais p/ não duplicar. */
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = {} }
  const title = typeof data.title === 'string' && data.title ? data.title : '🏘️ Aldeia Viva'
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body : 'Há novidades na aldeia.',
    tag: typeof data.tag === 'string' ? data.tag : 'aldeia-viva',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: typeof data.url === 'string' ? data.url : '/#diario' },
  }))
})
/* O browser pode rodar a subscrição: recria com a chave pública atual e
   avisa as janelas abertas para a registarem no servidor (a app também
   refresca a subscrição ao abrir, com a permissão já concedida). */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const res = await fetch('/api/push')
      const data = await res.json()
      if (!data || !data.publicKey) return
      const padding = '='.repeat((4 - (data.publicKey.length % 4)) % 4)
      const b64 = (data.publicKey + padding).replace(/-/g, '+').replace(/_/g, '/')
      const raw = atob(b64)
      const key = new Uint8Array(raw.length)
      for (let i = 0; i < raw.length; i++) key[i] = raw.charCodeAt(i)
      await self.registration.pushManager.subscribe({
        userVisibleOnly: true, applicationServerKey: key,
      })
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of clients) client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' })
    } catch { /* a app re-subscreve ao abrir */ }
  })())
})
/* Tocar na notificação (local ou push) abre/foca a aldeia no diário. */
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
