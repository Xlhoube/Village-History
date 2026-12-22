/* Notificações de eventos especiais da aldeia.
   Duas vias, mesma tag (o sistema substitui, não duplica):
   - servidor Web Push (src/push.ts + api/push.ts): chega mesmo com a
     app fechada, a partir dos eventos detetados ao sincronizar;
   - locais (este ficheiro): fallback com a app aberta/segundo plano,
     via service worker ou Notification API.
   A permissão só é pedida a partir do botão nas Definições. */

import type { DiaryEntry } from './types/simulation'

export type SpecialEventType = 'casamento' | 'nascimento' | 'falecimento' | 'nova_casa' | 'nova_empresa'

export const SPECIAL_EVENT_LABELS: Record<SpecialEventType, { label: string; icon: string }> = {
  casamento: { label: 'Casamentos', icon: '💍' },
  nascimento: { label: 'Nascimentos', icon: '👶' },
  falecimento: { label: 'Falecimentos', icon: '🕯️' },
  nova_casa: { label: 'Nova casa', icon: '🏠' },
  nova_empresa: { label: 'Nova empresa / serviço', icon: '🏪' },
}

export interface NotificationPrefs {
  enabled: boolean
  types: Record<SpecialEventType, boolean>
}

export const NOTIFICATION_PREFS_KEY = 'aldeia-viva-notifications-v1'

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  enabled: false,
  types: { casamento: true, nascimento: true, falecimento: true, nova_casa: true, nova_empresa: true },
}

export function readNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(NOTIFICATION_PREFS_KEY)
    if (!raw) return structuredClone(DEFAULT_NOTIFICATION_PREFS)
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>
    return {
      enabled: Boolean(parsed.enabled),
      types: { ...DEFAULT_NOTIFICATION_PREFS.types, ...(parsed.types ?? {}) },
    }
  } catch {
    return structuredClone(DEFAULT_NOTIFICATION_PREFS)
  }
}

export function storeNotificationPrefs(prefs: NotificationPrefs): void {
  try { localStorage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(prefs)) } catch { /* ignore */ }
}

/** Classifica uma entrada do Diário; null = não é evento especial. */
export function classifySpecialEvent(entry: DiaryEntry): SpecialEventType | null {
  switch (entry.category) {
    case 'casamento': return 'casamento'
    case 'nascimento': return entry.title.startsWith('Nascimento') ? 'nascimento' : null
    case 'morte': return 'falecimento'
    case 'evolucao':
      if (/^Nova moradia construída/.test(entry.title)) return 'nova_casa'
      if (/^Novo negócio: abriu/.test(entry.title)) return 'nova_empresa'
      return null
    default: return null
  }
}

export interface SpecialEvent { type: SpecialEventType; title: string; text: string; entryId: string }

export function specialEventsFrom(entries: DiaryEntry[], prefs: NotificationPrefs): SpecialEvent[] {
  if (!prefs.enabled) return []
  const out: SpecialEvent[] = []
  for (const entry of entries) {
    const type = classifySpecialEvent(entry)
    if (type && prefs.types[type]) out.push({ type, title: entry.title, text: entry.text, entryId: entry.id })
  }
  return out
}

export interface NotificationPayload { title: string; body: string; tag: string }

/* Anti-spam: no máximo MAX_PER_WINDOW notificações por janela; lotes com
   mais de GROUP_THRESHOLD eventos (ex.: catch-up após ausência)
   viram uma única notificação-resumo. */
export const MAX_PER_WINDOW = 4
export const WINDOW_MS = 15 * 60 * 1000
export const GROUP_THRESHOLD = 3

export function planNotifications(
  events: SpecialEvent[],
  villageName: string,
  now: number,
  recentTimestamps: number[],
): { payloads: NotificationPayload[]; timestamps: number[] } {
  const recent = recentTimestamps.filter((t) => now - t < WINDOW_MS)
  if (events.length === 0) return { payloads: [], timestamps: recent }
  const budget = Math.max(0, MAX_PER_WINDOW - recent.length)
  if (budget === 0) return { payloads: [], timestamps: recent }

  if (events.length > GROUP_THRESHOLD || events.length > budget) {
    const counts = new Map<SpecialEventType, number>()
    for (const e of events) counts.set(e.type, (counts.get(e.type) ?? 0) + 1)
    const parts = [...counts.entries()].map(([t, n]) => `${SPECIAL_EVENT_LABELS[t].icon} ${n}`)
    return {
      payloads: [{
        title: `🏘️ Novidades em ${villageName}`,
        body: `${events.length} eventos especiais: ${parts.join(' · ')}. Toca para ver o diário.`,
        tag: 'aldeia-viva-resumo',
      }],
      timestamps: [...recent, now],
    }
  }

  const payloads = events.map((e) => ({
    title: `${SPECIAL_EVENT_LABELS[e.type].icon} ${e.title}`,
    body: e.text,
    tag: `aldeia-viva-${e.entryId}`,
  }))
  return { payloads, timestamps: [...recent, ...payloads.map(() => now)] }
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported'

export function notificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return Notification.permission
}

/** Só chamar a partir de um gesto do utilizador (botão nas Definições). */
export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (notificationPermission() === 'unsupported') return 'unsupported'
  try { return await Notification.requestPermission() } catch { return notificationPermission() }
}

async function showOne(payload: NotificationPayload): Promise<void> {
  const options: NotificationOptions = {
    body: payload.body,
    tag: payload.tag,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: '/#diario' },
  }
  // Via service worker: funciona com a PWA em segundo plano e é a única
  // via no Chrome Android. Fallback: Notification direta (desktop).
  try {
    const reg = await navigator.serviceWorker?.ready
    if (reg?.showNotification) { await reg.showNotification(payload.title, options); return }
  } catch { /* cai para o fallback */ }
  try { new Notification(payload.title, options) } catch { /* sem permissão/suporte */ }
}

/** Agrupa eventos que chegam em rajada (catch-up) numa janela curta. */
export class SpecialEventNotifier {
  private queue: SpecialEvent[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private timestamps: number[] = []

  private batchMs: number
  constructor(batchMs = 4000) { this.batchMs = batchMs }

  enqueue(events: SpecialEvent[], villageName: string): void {
    if (events.length === 0 || notificationPermission() !== 'granted') return
    this.queue.push(...events)
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      const batch = this.queue
      this.queue = []
      const { payloads, timestamps } = planNotifications(batch, villageName, Date.now(), this.timestamps)
      this.timestamps = timestamps
      for (const p of payloads) void showOne(p)
    }, this.batchMs)
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.queue = []
  }
}
