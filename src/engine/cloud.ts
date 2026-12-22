// Rede multi-aldeia (cliente): guardar/carregar a aldeia na nuvem
// (Neon, via /api/aldeias), listar aldeias reais e visitar só leitura.
//
// Identidade anónima por aparelho: userId + token secreto em
// localStorage. O «código de ligação» (aldeia + utilizador + token)
// permite continuar a mesma aldeia noutro aparelho — quem o tiver,
// tem a chave; mostrar só a quem o dono quiser.
//
// Tudo é best-effort: sem rede, sem DATABASE_URL ou com erro, a app
// continua 100% local e tenta outra vez mais tarde.

import type { BiomeId, VillageExchange, WorldState } from '../types/simulation'
import type { NeighborVillage } from './neighbors'
import { isValidWorldState, migrateWorldState } from './persistence'
import { suggestDemonym } from './biomes'

const IDENTITY_KEY = 'aldeia-viva-cloud-identity-v1'
const REVISION_KEY = 'aldeia-viva-cloud-revision-v1'

export interface CloudIdentity {
  userId: string
  token: string
  villageId: string | null
}

export interface CloudVillageSummary {
  id: string
  name: string
  biome: BiomeId
  population: number
  demonym?: string
  specialties: string[]
  lacks: string[]
  layoutFingerprint: string | null
  updatedAt: string | null
}

export type CloudStatus =
  | { kind: 'unknown' }
  | { kind: 'local'; reason: string }
  | { kind: 'synced'; revision: number; atMs: number }
  | { kind: 'error'; reason: string }

function randomId(prefix: string): string {
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  const body = Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('')
  return `${prefix}_${body.slice(0, 28)}`
}

export function readIdentity(): CloudIdentity | null {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CloudIdentity>
    if (typeof parsed.userId !== 'string' || typeof parsed.token !== 'string') return null
    return {
      userId: parsed.userId,
      token: parsed.token,
      villageId: typeof parsed.villageId === 'string' ? parsed.villageId : null,
    }
  } catch {
    return null
  }
}

export function storeIdentity(identity: CloudIdentity): void {
  try {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity))
  } catch { /* aparelho sem storage: fica só nesta sessão */ }
}

export function ensureIdentity(villageId: string | null): CloudIdentity {
  const existing = readIdentity()
  if (existing) {
    if (villageId && existing.villageId !== villageId) {
      const next = { ...existing, villageId }
      storeIdentity(next)
      return next
    }
    return existing
  }
  const identity: CloudIdentity = {
    userId: randomId('utilizador'),
    token: randomId('segredo') + randomId('x').slice(2),
    villageId,
  }
  storeIdentity(identity)
  return identity
}

export function readRevision(): number | null {
  try {
    const n = Number(localStorage.getItem(REVISION_KEY))
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null
  } catch {
    return null
  }
}

export function storeRevision(revision: number): void {
  try {
    localStorage.setItem(REVISION_KEY, String(revision))
  } catch { /* ignore */ }
}

// --- Código de ligação (outro aparelho, mesma aldeia) ---------------------

export function encodePairingCode(identity: CloudIdentity): string | null {
  if (!identity.villageId) return null
  const payload = JSON.stringify({
    v: 1, u: identity.userId, t: identity.token, a: identity.villageId,
  })
  return btoa(payload).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodePairingCode(code: string): CloudIdentity | null {
  try {
    const b64 = code.trim().replace(/-/g, '+').replace(/_/g, '/')
    const parsed = JSON.parse(atob(b64)) as { u?: unknown; t?: unknown; a?: unknown }
    if (typeof parsed.u !== 'string' || typeof parsed.t !== 'string' || typeof parsed.a !== 'string') {
      return null
    }
    if (!/^[a-zA-Z0-9_-]{6,80}$/.test(parsed.u) || !/^[a-zA-Z0-9_-]{6,80}$/.test(parsed.a)) return null
    if (!/^[a-zA-Z0-9_-]{24,128}$/.test(parsed.t)) return null
    return { userId: parsed.u, token: parsed.t, villageId: parsed.a }
  } catch {
    return null
  }
}

// --- Estado leve para a nuvem (fotos ficam no aparelho) -------------------

/** Cópia sem dataUrls pesados; a aldeia continua completa no aparelho. */
export function cloudStateCopy(state: WorldState): WorldState {
  return {
    ...state,
    photos: [],
    diary: state.diary.slice(0, 3000),
    wallPosts: (state.wallPosts ?? []).slice(0, 200),
    newspapers: state.newspapers.slice(0, 30),
    dailySummaries: state.dailySummaries.slice(0, 120),
    statsHistory: state.statsHistory.slice(-400),
  }
}

async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
}

export interface CloudListResult {
  configured: boolean
  villages: CloudVillageSummary[]
}

export async function listCloudVillages(): Promise<CloudListResult> {
  try {
    const res = await apiFetch('/api/aldeias')
    if (!res.ok) return { configured: false, villages: [] }
    const data = (await res.json()) as Partial<CloudListResult>
    return {
      configured: data.configured === true,
      villages: Array.isArray(data.villages) ? data.villages : [],
    }
  } catch {
    return { configured: false, villages: [] }
  }
}

/** Snapshot público de uma aldeia real, na forma que a visita já sabe mostrar. */
export async function fetchCloudVillageVisit(id: string): Promise<NeighborVillage | null> {
  try {
    const res = await apiFetch(`/api/aldeias?id=${encodeURIComponent(id)}`)
    if (!res.ok) return null
    const data = (await res.json()) as { village?: Record<string, unknown> }
    const v = data.village
    if (!v || typeof v.name !== 'string') return null
    return {
      id,
      name: v.name,
      biome: (typeof v.biome === 'string' ? v.biome : 'costa') as BiomeId,
      layoutSeed: typeof v.layoutSeed === 'number' ? v.layoutSeed : 0,
      layoutFingerprint: typeof v.layoutFingerprint === 'string' ? v.layoutFingerprint : '',
      population: typeof v.population === 'number' ? v.population : 0,
      demonym: typeof v.demonym === 'string' && v.demonym ? v.demonym : suggestDemonym(v.name),
      specialties: Array.isArray(v.specialties) ? v.specialties.map(String) : [],
      lacks: Array.isArray(v.lacks) ? v.lacks.map(String) : [],
      locations: Array.isArray(v.locations) ? (v.locations as NeighborVillage['locations']) : [],
      wallPosts: Array.isArray(v.wallPosts)
        ? (v.wallPosts as NeighborVillage['wallPosts'])
        : [],
      newspaper: (v.newspaper as NeighborVillage['newspaper']) ?? { headline: '', lines: [] },
    }
  } catch {
    return null
  }
}

export interface CloudLoadResult {
  state: WorldState
  revision: number
  totalTicks: number
}

/** Estado completo da nossa aldeia (exige o token da identidade). */
export async function loadCloudVillage(identity: CloudIdentity): Promise<CloudLoadResult | null> {
  if (!identity.villageId) return null
  try {
    const res = await apiFetch(
      `/api/aldeias?id=${encodeURIComponent(identity.villageId)}&full=1`,
      { headers: { 'x-village-token': identity.token } },
    )
    if (!res.ok) return null
    const data = (await res.json()) as { state?: unknown; revision?: unknown; totalTicks?: unknown }
    if (!isValidWorldState(data.state)) return null
    return {
      state: migrateWorldState(data.state),
      revision: typeof data.revision === 'number' ? data.revision : 0,
      totalTicks: typeof data.totalTicks === 'number' ? data.totalTicks : data.state.clock.totalTicks,
    }
  } catch {
    return null
  }
}

export type CloudSaveOutcome =
  | { kind: 'saved'; revision: number }
  | { kind: 'conflict'; revision: number; totalTicks: number }
  | { kind: 'local' }
  | { kind: 'error' }

export async function saveCloudVillage(
  identity: CloudIdentity,
  state: WorldState,
  baseRevision: number | null,
): Promise<CloudSaveOutcome> {
  const villageId = identity.villageId ?? state.villageProfile?.id
  if (!villageId) return { kind: 'local' }
  try {
    const res = await apiFetch('/api/aldeias', {
      method: 'POST',
      body: JSON.stringify({
        userId: identity.userId,
        villageId,
        token: identity.token,
        baseRevision,
        state: cloudStateCopy(state),
      }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean; revision?: number; totalTicks?: number
    }
    if (res.status === 409) {
      return {
        kind: 'conflict',
        revision: typeof data.revision === 'number' ? data.revision : 0,
        totalTicks: typeof data.totalTicks === 'number' ? data.totalTicks : 0,
      }
    }
    if (!res.ok) return { kind: data.configured === false ? 'local' : 'error' }
    if (data.configured === false) return { kind: 'local' }
    const revision = typeof data.revision === 'number' ? data.revision : (baseRevision ?? 0) + 1
    storeRevision(revision)
    if (identity.villageId !== villageId) storeIdentity({ ...identity, villageId })
    return { kind: 'saved', revision }
  } catch {
    return { kind: 'error' }
  }
}

// --- Simulação no servidor, opt-in (/api/simulacao) -----------------------

export interface ServerSimStatus {
  configured: boolean
  enabled: boolean
  lastServerSimAt: string | null
}

/** Estado do opt-in; null = aldeia ainda não está na nuvem/sem rede. */
export async function fetchServerSimStatus(
  identity: CloudIdentity,
): Promise<ServerSimStatus | null> {
  if (!identity.villageId) return null
  try {
    const res = await apiFetch('/api/simulacao', {
      method: 'POST',
      body: JSON.stringify({
        action: 'estado', villageId: identity.villageId, token: identity.token,
      }),
    })
    const data = (await res.json().catch(() => ({}))) as Partial<ServerSimStatus>
    if (!res.ok) {
      return data.configured === false
        ? { configured: false, enabled: false, lastServerSimAt: null }
        : null
    }
    return {
      configured: data.configured === true,
      enabled: data.enabled === true,
      lastServerSimAt: typeof data.lastServerSimAt === 'string'
        ? data.lastServerSimAt
        : null,
    }
  } catch {
    return null
  }
}

/** Liga/desliga o opt-in. Devolve o novo estado ou null em erro. */
export async function setServerSimEnabled(
  identity: CloudIdentity,
  enabled: boolean,
): Promise<ServerSimStatus | null> {
  if (!identity.villageId) return null
  try {
    const res = await apiFetch('/api/simulacao', {
      method: 'POST',
      body: JSON.stringify({
        action: enabled ? 'ativar' : 'desativar',
        villageId: identity.villageId,
        token: identity.token,
      }),
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => ({}))) as Partial<ServerSimStatus>
    return {
      configured: data.configured === true,
      enabled: data.enabled === true,
      lastServerSimAt: typeof data.lastServerSimAt === 'string'
        ? data.lastServerSimAt
        : null,
    }
  } catch {
    return null
  }
}

// --- Trocas entre aldeias reais (/api/trocas) ------------------------------

export interface ExchangeInbox {
  configured: boolean
  incoming: VillageExchange[]
  outgoing: (VillageExchange & { status?: string })[]
}

export async function fetchExchangeInbox(
  identity: CloudIdentity,
): Promise<ExchangeInbox> {
  if (!identity.villageId) return { configured: false, incoming: [], outgoing: [] }
  try {
    const res = await apiFetch(
      `/api/trocas?villageId=${encodeURIComponent(identity.villageId)}`,
      { headers: { 'x-village-token': identity.token } },
    )
    if (!res.ok) return { configured: false, incoming: [], outgoing: [] }
    const data = (await res.json()) as Partial<ExchangeInbox>
    return {
      configured: data.configured === true,
      incoming: Array.isArray(data.incoming) ? data.incoming : [],
      outgoing: Array.isArray(data.outgoing) ? data.outgoing : [],
    }
  } catch {
    return { configured: false, incoming: [], outgoing: [] }
  }
}

/** Propõe uma troca; devolve o id no servidor ou null (limite/erro). */
export async function proposeExchange(
  identity: CloudIdentity, draft: VillageExchange,
): Promise<string | null> {
  if (!identity.villageId) return null
  try {
    const res = await apiFetch('/api/trocas', {
      method: 'POST',
      body: JSON.stringify({
        action: 'propor',
        villageId: identity.villageId,
        token: identity.token,
        exchange: {
          kind: draft.kind,
          toVillageId: draft.toVillageId,
          good: draft.good,
          quantity: draft.quantity,
          price: draft.price,
          transport: draft.transport,
          resident: draft.resident,
          text: draft.text,
          authorName: draft.authorName,
        },
      }),
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => ({}))) as { exchangeId?: unknown }
    return typeof data.exchangeId === 'string' ? data.exchangeId : null
  } catch {
    return null
  }
}

export async function resolveExchange(
  identity: CloudIdentity, exchangeId: string, accept: boolean,
): Promise<boolean> {
  if (!identity.villageId) return false
  try {
    const res = await apiFetch('/api/trocas', {
      method: 'POST',
      body: JSON.stringify({
        action: accept ? 'confirmar' : 'recusar',
        villageId: identity.villageId,
        token: identity.token,
        exchangeId,
      }),
    })
    return res.ok
  } catch {
    return false
  }
}
