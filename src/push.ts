/* Web Push do cliente: subscreve este aparelho no servidor (/api/push)
   para receber eventos especiais mesmo com a app fechada.
   A permissão do browser só é pedida nas Definições (notifications.ts);
   aqui nunca se pede permissão — só se usa a já concedida.
   Tudo best-effort: sem servidor/sem Neon, ficam as notificações locais. */

import type { WorldState } from './types/simulation'
import type { NotificationPrefs } from './notifications'
import {
  ensureIdentity, readIdentity, readRevision, saveCloudVillage,
  type CloudIdentity,
} from './engine/cloud'

export type PushStatus = 'ok' | 'local' | 'unsupported' | 'denied' | 'error'

export function pushSupported(): boolean {
  return typeof window !== 'undefined' &&
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function identityForWorld(world: WorldState | null): CloudIdentity {
  const villageId = readIdentity()?.villageId ?? world?.villageProfile?.id ?? null
  return ensureIdentity(villageId)
}

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export async function fetchPushPublicKey(): Promise<string | null> {
  try {
    const res = await fetch('/api/push')
    if (!res.ok) return null
    const data = (await res.json()) as { configured?: boolean; publicKey?: unknown }
    return data.configured && typeof data.publicKey === 'string' ? data.publicKey : null
  } catch {
    return null
  }
}

async function postPush(body: Record<string, unknown>): Promise<Response | null> {
  try {
    return await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return null
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null
  try {
    const reg = await navigator.serviceWorker.ready
    return await reg.pushManager.getSubscription()
  } catch {
    return null
  }
}

/**
 * Garante subscrição ativa neste aparelho e registada no servidor.
 * Pré-condição: permissão já concedida (Definições). Se a aldeia ainda
 * não estiver na nuvem, sincroniza primeiro e tenta outra vez.
 */
export async function ensurePushSubscription(
  world: WorldState | null,
  prefs: NotificationPrefs,
): Promise<PushStatus> {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission !== 'granted') return 'denied'
  const publicKey = await fetchPushPublicKey()
  if (!publicKey) return 'local'

  let subscription = await currentSubscription()
  try {
    const reg = await navigator.serviceWorker.ready
    if (subscription) {
      // Se a chave VAPID rodou no servidor, a subscrição antiga morre:
      // compara a chave com que foi criada e recria se for diferente.
      const existingKey = subscription.options.applicationServerKey
      const wanted = urlBase64ToUint8Array(publicKey)
      const same = existingKey !== null &&
        new Uint8Array(existingKey).length === wanted.length &&
        new Uint8Array(existingKey).every((b, i) => b === wanted[i])
      if (!same) {
        await subscription.unsubscribe().catch(() => false)
        subscription = null
      }
    }
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      })
    }
  } catch {
    return 'error'
  }

  const identity = identityForWorld(world)
  if (!identity.villageId) return 'local'
  const payload = {
    action: 'subscribe',
    villageId: identity.villageId,
    token: identity.token,
    subscription: subscription.toJSON(),
    prefs,
  }
  let res = await postPush(payload)
  if (res && res.status === 403 && world) {
    // Aldeia ainda não sincronizada: sobe-a e repete o registo.
    await saveCloudVillage(identity, world, readRevision()).catch(() => null)
    res = await postPush(payload)
  }
  if (!res) return 'error'
  if (res.ok) return 'ok'
  const data = (await res.json().catch(() => ({}))) as { configured?: boolean }
  return data.configured === false ? 'local' : 'error'
}

/** Atualiza preferências no servidor (toggles por tipo), se já subscrito. */
export async function syncPushPrefs(
  world: WorldState | null,
  prefs: NotificationPrefs,
): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) return
  const identity = identityForWorld(world)
  if (!identity.villageId) return
  await postPush({
    action: 'prefs',
    villageId: identity.villageId,
    token: identity.token,
    endpoint: subscription.endpoint,
    prefs,
  })
}

/** Desliga neste aparelho: apaga no servidor e cancela a subscrição. */
export async function removePushSubscription(world: WorldState | null): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) return
  const identity = identityForWorld(world)
  if (identity.villageId) {
    await postPush({
      action: 'unsubscribe',
      villageId: identity.villageId,
      token: identity.token,
      endpoint: subscription.endpoint,
    })
  }
  await subscription.unsubscribe().catch(() => false)
}

/** Push de teste às subscrições da própria aldeia (Definições). */
export async function sendTestPush(
  world: WorldState | null,
): Promise<{ sent: number; status: PushStatus }> {
  const identity = identityForWorld(world)
  if (!identity.villageId) return { sent: 0, status: 'local' }
  const res = await postPush({
    action: 'teste', villageId: identity.villageId, token: identity.token,
  })
  if (!res) return { sent: 0, status: 'error' }
  const data = (await res.json().catch(() => ({}))) as {
    configured?: boolean; sent?: unknown
  }
  if (!res.ok) return { sent: 0, status: data.configured === false ? 'local' : 'error' }
  return { sent: typeof data.sent === 'number' ? data.sent : 0, status: 'ok' }
}
