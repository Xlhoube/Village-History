/* PWA: instalação + pop-up de nova versão.
   - Captura o beforeinstallprompt para o botão «Instalar app» e para
     o pop-up de instalação (InstallBanner), que aparece mesmo quando
     o Chrome não dispara o pedido (ex.: logo após desinstalar).
   - Regista o service worker e verifica atualizações periodicamente e ao
     voltar à aba. Quando há versão nova (service worker à espera e/ou
     /version.json diferente), mostra um pop-up com as novidades e os
     botões «Atualizar agora» / «Mais tarde», uma vez por versão, sem
     interromper um modal aberto. Só ao aceitar é que o novo service
     worker assume o controlo e a página recarrega (o save vive em
     localStorage/IndexedDB, não se perde). */
import { APP_VERSION, type VersionInfo } from './version'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferredPrompt: BeforeInstallPromptEvent | null =
  (typeof window !== 'undefined'
    ? (window as unknown as { __aldeiaInstallPrompt?: BeforeInstallPromptEvent }).__aldeiaInstallPrompt ?? null
    : null)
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

/* Adiar o pop-up de instalação («Agora não»): não volta durante
   7 dias. Sem registo anterior (ex.: acabou de desinstalar e abriu o
   link), o pop-up aparece logo. */
export const INSTALL_SNOOZE_KEY = 'aldeia-viva-instalar-adiado-ate'
export const INSTALL_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

export function isInstallSnoozed(now: number = Date.now()): boolean {
  try {
    const until = Number(localStorage.getItem(INSTALL_SNOOZE_KEY) ?? 0)
    return Number.isFinite(until) && until > now
  } catch { return false }
}

export function snoozeInstall(now: number = Date.now()): void {
  try { localStorage.setItem(INSTALL_SNOOZE_KEY, String(now + INSTALL_SNOOZE_MS)) } catch { /* ignore */ }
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
    try { localStorage.removeItem(INSTALL_SNOOZE_KEY) } catch { /* ignore */ }
    notify()
  })
}

const UPDATED_FLAG = 'aldeia-viva-nova-versao'
const DISMISSED_KEY = 'aldeia-viva-update-adiada'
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

/* --- Pop-up de nova versão ------------------------------------------- */
let pendingUpdate: { info: VersionInfo; apply: () => void } | null = null
let popupShownFor: string | null = null

function dismissedVersion(): string | null {
  try { return localStorage.getItem(DISMISSED_KEY) } catch { return null }
}

/** Não interrompe ação crítica: modal aberto ou campo a ser editado. */
function busyNow(): boolean {
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return true
  // Não cobrir o menu inicial (entrada/configuração): espera até entrar.
  if (document.querySelector('.landing, .setup-menu')) return true
  const a = document.activeElement
  return Boolean(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'))
}

function showUpdatePopup() {
  if (!pendingUpdate || popupShownFor === pendingUpdate.info.version) return
  if (dismissedVersion() === pendingUpdate.info.version) return
  if (busyNow()) { window.setTimeout(showUpdatePopup, 4000); return }
  popupShownFor = pendingUpdate.info.version
  const { info, apply } = pendingUpdate

  const backdrop = document.createElement('div')
  backdrop.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(10,18,14,.48);display:flex;align-items:flex-end;justify-content:center;padding:16px'
  const card = document.createElement('div')
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-modal', 'true')
  card.setAttribute('aria-label', 'Nova versão da Aldeia Viva disponível')
  card.style.cssText = 'background:var(--bg-surface,#fff);color:var(--text-primary,#222);border:1px solid var(--border,#ccc);border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.3);max-width:430px;width:100%;padding:20px;font:400 .95rem/1.45 system-ui,sans-serif'
  const title = document.createElement('h2')
  title.textContent = '✨ Nova versão da aldeia'
  title.style.cssText = 'margin:0 0 4px;font-size:1.15rem'
  const sub = document.createElement('p')
  sub.textContent = `Versão ${info.version} — o que muda:`
  sub.style.cssText = 'margin:0 0 10px;opacity:.75'
  const list = document.createElement('ul')
  list.style.cssText = 'margin:0 0 16px;padding-left:20px;display:grid;gap:6px'
  for (const note of info.notes.slice(0, 6)) {
    const li = document.createElement('li')
    li.textContent = note
    list.appendChild(li)
  }
  if (!info.notes.length) {
    const li = document.createElement('li')
    li.textContent = 'Melhorias e correções na aldeia.'
    list.appendChild(li)
  }
  const row = document.createElement('div')
  row.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap'
  const later = document.createElement('button')
  later.type = 'button'
  later.textContent = 'Mais tarde'
  later.style.cssText = 'flex:1;min-height:46px;border-radius:12px;border:1px solid var(--border,#bbb);background:transparent;color:inherit;font:600 .95rem system-ui,sans-serif;cursor:pointer'
  const now = document.createElement('button')
  now.type = 'button'
  now.textContent = 'Atualizar agora'
  now.style.cssText = 'flex:1;min-height:46px;border-radius:12px;border:0;background:#1e7a4c;color:#fff;font:700 .95rem system-ui,sans-serif;cursor:pointer'
  const close = () => backdrop.remove()
  later.addEventListener('click', () => {
    try { localStorage.setItem(DISMISSED_KEY, info.version) } catch { /* ignore */ }
    close()
  })
  now.addEventListener('click', () => {
    now.disabled = true
    now.textContent = 'A atualizar…'
    try { sessionStorage.setItem(UPDATED_FLAG, '1') } catch { /* ignore */ }
    apply()
    // Se o service worker não assumir (ex.: sem waiting), recarrega na
    // mesma para apanhar os assets novos da rede.
    window.setTimeout(() => window.location.reload(), 2500)
  })
  row.append(later, now)
  card.append(title, sub, list, row)
  backdrop.appendChild(card)
  document.body.appendChild(backdrop)
  now.focus({ preventScroll: true })
}

async function fetchLatestVersion(): Promise<VersionInfo | null> {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return null
    const data = await res.json() as Partial<VersionInfo>
    if (!data.version || data.version === APP_VERSION) return null
    return { version: data.version, notes: Array.isArray(data.notes) ? data.notes.filter((n) => typeof n === 'string') : [] }
  } catch { return null }
}

export type PwaBrowser = 'chrome' | 'samsung' | 'firefox' | 'ios' | 'outro'

/** Só o Chrome/Edge oferecem beforeinstallprompt; Samsung/Firefox e
    browsers dentro de outras apps não disparam o prompt de instalação. */
export function pwaBrowser(): PwaBrowser {
  if (typeof navigator === 'undefined') return 'outro'
  const ua = navigator.userAgent
  if (isIos()) return 'ios'
  if (/SamsungBrowser/i.test(ua)) return 'samsung'
  if (/Firefox|FxiOS/i.test(ua)) return 'firefox'
  if (/Chrome|Chromium|EdgA|OPR/i.test(ua) && !/wv\)|FBAN|FBAV|Instagram/i.test(ua)) return 'chrome'
  return 'outro'
}

export interface PwaDiagnostics {
  standalone: boolean
  canPrompt: boolean
  browser: PwaBrowser
  serviceWorker: boolean
  controlled: boolean
}

export function pwaDiagnostics(): PwaDiagnostics {
  return {
    standalone: isStandalone(),
    canPrompt: canPromptInstall(),
    browser: pwaBrowser(),
    serviceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    controlled: typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller),
  }
}

let registered = false

export function registerPwa() {
  if (registered || !import.meta.env.PROD || !('serviceWorker' in navigator)) return
  registered = true
  // Registo imediato (sem esperar pelo load): o Chrome só avalia a
  // instalabilidade com o service worker ativo e a controlar a página.
  const start = () => {
    showUpdatedToast()
    navigator.storage?.persist?.().catch(() => {})

    const hadController = Boolean(navigator.serviceWorker.controller)
    let reloading = false
    let userAccepted = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Só recarrega depois de o utilizador aceitar no pop-up (ou na
      // primeira instalação nunca recarrega).
      if (!hadController || reloading || !userAccepted) return
      try {
        const last = Number(sessionStorage.getItem(RELOAD_GUARD) ?? 0)
        if (Date.now() - last < 30_000) return // anti-loop
        sessionStorage.setItem(RELOAD_GUARD, String(Date.now()))
      } catch { /* sem sessionStorage: recarrega na mesma, uma vez */ }
      reloading = true
      window.setTimeout(() => window.location.reload(), 400)
    })

    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        const announce = async (waiting: ServiceWorker | null) => {
          const info = await fetchLatestVersion()
            ?? { version: 'nova', notes: [] }
          pendingUpdate = {
            info,
            apply: () => {
              userAccepted = true
              const target = reg.waiting ?? waiting
              if (target) target.postMessage('SKIP_WAITING')
              else reg.update().catch(() => {})
            },
          }
          showUpdatePopup()
        }
        // Já havia uma versão à espera de uma visita anterior.
        if (reg.waiting && hadController) void announce(reg.waiting)
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing
          if (!installing) return
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && hadController) void announce(reg.waiting ?? installing)
          })
        })
        const check = () => {
          reg.update().catch(() => {})
          // Mesmo sem service worker novo detetado, uma versão nova no
          // servidor merece pop-up (ex.: assets novos, SW igual).
          void fetchLatestVersion().then((info) => {
            if (info && pendingUpdate?.info.version !== info.version) void announce(reg.waiting)
          })
        }
        check()
        window.setInterval(check, UPDATE_CHECK_MS)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') check()
        })
        window.addEventListener('online', check)
        window.addEventListener('focus', check)
        // Offline logo após a 1.ª visita: pede ao SW para guardar os
        // assets (JS/CSS com hash) que esta visita já carregou.
        navigator.serviceWorker.ready.then((ready) => {
          const urls = performance.getEntriesByType('resource')
            .map((e) => e.name)
            .filter((u) => u.startsWith(window.location.origin))
          ready.active?.postMessage({ type: 'CACHE_URLS', urls: ['/', ...urls] })
        }).catch(() => {})
      })
      .catch(() => {})
  }
  if (document.readyState === 'complete') start()
  else {
    start()
    window.addEventListener('load', showUpdatedToast)
  }
}
