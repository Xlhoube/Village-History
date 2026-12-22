/* PWA: instalação + atualização automática.
   - Captura o beforeinstallprompt para o botão «Instalar app».
   - Regista o service worker, verifica atualizações periodicamente e ao
     voltar à aba; quando uma versão nova assume o controlo, recarrega uma
     vez (o save vive em localStorage/IndexedDB, não se perde) e mostra um
     aviso discreto «Nova versão instalada». */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((fn) => fn())
}

export function subscribeInstall(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function canPromptInstall(): boolean {
  return deferredPrompt !== null && !installed
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true ||
    installed
  )
}

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable'
  const evt = deferredPrompt
  deferredPrompt = null
  notify()
  await evt.prompt()
  const choice = await evt.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
  if (choice.outcome === 'accepted') installed = true
  notify()
  return choice.outcome
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e as BeforeInstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferredPrompt = null
    notify()
  })
}

const UPDATED_FLAG = 'aldeia-viva-nova-versao'
const RELOAD_GUARD = 'aldeia-viva-ultimo-reload-update'
const UPDATE_CHECK_MS = 15 * 60 * 1000

function showUpdatedToast() {
  try {
    if (sessionStorage.getItem(UPDATED_FLAG) !== '1') return
    sessionStorage.removeItem(UPDATED_FLAG)
  } catch { return }
  const el = document.createElement('div')
  el.setAttribute('role', 'status')
  el.textContent = '✨ Nova versão instalada'
  el.style.cssText = [
    'position:fixed', 'left:50%', 'bottom:18px', 'transform:translateX(-50%)',
    'z-index:9999', 'padding:10px 18px', 'border-radius:999px',
    'background:var(--bg-surface,#fff)', 'color:var(--text-primary,#222)',
    'border:1px solid var(--border,#ccc)', 'box-shadow:0 8px 28px rgba(0,0,0,.22)',
    'font:600 .88rem system-ui,sans-serif', 'pointer-events:none',
  ].join(';')
  document.body.appendChild(el)
  window.setTimeout(() => el.remove(), 4500)
}

export function registerPwa() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    showUpdatedToast()
    navigator.storage?.persist?.().catch(() => {})

    const hadController = Boolean(navigator.serviceWorker.controller)
    let reloading = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Primeira instalação não recarrega; só quando uma versão nova
      // substitui a anterior.
      if (!hadController || reloading) return
      try {
        const last = Number(sessionStorage.getItem(RELOAD_GUARD) ?? 0)
        if (Date.now() - last < 30_000) return // anti-loop
        sessionStorage.setItem(RELOAD_GUARD, String(Date.now()))
        sessionStorage.setItem(UPDATED_FLAG, '1')
      } catch { /* sem sessionStorage: recarrega na mesma, uma vez */ }
      reloading = true
      // Pequena espera para não apanhar o utilizador a meio de um clique;
      // o save já está persistido e o catch-up repõe o tempo decorrido.
      window.setTimeout(() => window.location.reload(), 600)
    })

    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        const check = () => { reg.update().catch(() => {}) }
        check()
        window.setInterval(check, UPDATE_CHECK_MS)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') check()
        })
        window.addEventListener('online', check)
        window.addEventListener('focus', check)
      })
      .catch(() => {})
  })
}
