// Rede multi-aldeia (cliente): guardar/carregar a aldeia na nuvem
// (Neon, via /api/aldeias), listar aldeias reais e visitar só leitura.
//
// Conta simples (email + palavra-passe, /api/conta): entrar noutro
// aparelho com o mesmo login continua a mesma aldeia — sem códigos.
// A identidade guardada é userId + token de sessão deste aparelho.
// O «código de ligação» antigo continua a funcionar como fallback.
//
// Tudo é best-effort: sem rede, sem DATABASE_URL ou com erro, a app
// continua 100% local e tenta outra vez mais tarde.

import type { BiomeId, VillageExchange, WorldState } from '../types/simulation'
import type { NeighborVillage } from './neighbors'
import { isValidWorldState, migrateWorldState } from './persistence'
import { suggestDemonym } from './biomes'

const IDENTITY_KEY = 'aldeia-viva-cloud-identity-v1'
const REVISION_KEY = 'aldeia-viva-cloud-revision-v1'

export type AccountLang = 'pt' | 'en' | 'es' | 'fr'

function normalizeAccountLang(value: unknown): AccountLang | null {
  return value === 'pt' || value === 'en' || value === 'es' || value === 'fr' ? value : null
}

export interface CloudIdentity {
  userId: string
  token: string
  villageId: string | null
  /** Email da conta, quando há login neste aparelho. */
  email?: string | null
  /** Idioma preferido associado à conta. */
  lang?: AccountLang | null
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
  totalTicks?: number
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
      email: typeof parsed.email === 'string' ? parsed.email : null,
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

export function clearRevision(): void {
  try {
    localStorage.removeItem(REVISION_KEY)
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
  error?: string
}

export async function listCloudVillages(): Promise<CloudListResult> {
  try {
    const res = await apiFetch('/api/aldeias')
    if (!res.ok) return { configured: false, villages: [], error: `http_${res.status}` }
    const data = (await res.json()) as Partial<CloudListResult>
    return {
      configured: data.configured === true,
      villages: Array.isArray(data.villages) ? data.villages : [],
    }
  } catch {
    return { configured: false, villages: [], error: 'network' }
  }
}

/** Lista todas as aldeias guardadas na conta/identidade atual na Neon. */
export async function listMyCloudVillages(identity: CloudIdentity): Promise<CloudListResult> {
  try {
    const res = await apiFetch('/api/aldeias?mine=1', {
      headers: {
        'x-user-id': identity.userId,
        'x-village-token': identity.token,
      },
    })
    if (!res.ok) return { configured: false, villages: [], error: `http_${res.status}` }
    const data = (await res.json()) as { configured?: boolean; villages?: CloudVillageSummary[] }
    return {
      configured: data.configured === true,
      villages: Array.isArray(data.villages) ? data.villages : [],
    }
  } catch {
    return { configured: false, villages: [], error: 'network' }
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
      residents: Array.isArray(v.residents) ? (v.residents as NeighborVillage['residents']) : [],
      hour: typeof v.hour === 'number' ? v.hour : undefined,
      phase: typeof v.phase === 'string' ? v.phase : undefined,
      weather: typeof v.weather === 'string' ? v.weather : undefined,
      generation: typeof v.generation === 'string' ? v.generation : undefined,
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
  | { kind: 'max_villages_reached' }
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
      configured?: boolean; revision?: number; totalTicks?: number; error?: string
    }
    if (res.status === 409) {
      return {
        kind: 'conflict',
        revision: typeof data.revision === 'number' ? data.revision : 0,
        totalTicks: typeof data.totalTicks === 'number' ? data.totalTicks : 0,
      }
    }
    if (res.status === 403 && data.error === 'max_villages_reached') {
      return { kind: 'max_villages_reached' }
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

/** Apagar a aldeia da nuvem (conta/dono). 'local' = sem nuvem/sem id. */
export type CloudDeleteOutcome = 'deleted' | 'not_found' | 'local' | 'error'

export async function deleteCloudVillage(
  identity: CloudIdentity,
): Promise<CloudDeleteOutcome> {
  if (!identity.villageId) return 'local'
  try {
    const res = await apiFetch(
      `/api/aldeias?id=${encodeURIComponent(identity.villageId)}`,
      { method: 'DELETE', headers: { 'x-village-token': identity.token } },
    )
    const data = (await res.json().catch(() => ({}))) as { configured?: boolean }
    if (data.configured === false) return 'local'
    if (res.status === 404) return 'not_found'
    return res.ok ? 'deleted' : 'error'
  } catch {
    return 'error'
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

// --- Conta (login simples, /api/conta) -------------------------------------

export interface AccountResult {
  identity: CloudIdentity
  /** Só ao registar/recuperar: mostrar uma vez e guardar bem. */
  recoveryCode?: string
  /** Registo repetido com a palavra-passe certa: sessão iniciada. */
  alreadyRegistered?: boolean
}

export type AccountOutcome =
  | { kind: 'ok'; result: AccountResult }
  | { kind: 'error'; message: string }

const ACCOUNT_ERRORS: Record<string, string> = {
  invalid_credentials: 'Email inválido ou palavra-passe com menos de 8 caracteres.',
  email_in_use: 'Esse email já tem conta. Tenta entrar.',
  bad_credentials: 'Email ou palavra-passe errados.',
  invalid_recovery: 'Preenche o email, o código de recuperação e uma palavra-passe nova (8+ caracteres).',
  bad_recovery: 'Código de recuperação errado para esse email.',
  rate_limited: 'Demasiadas tentativas. Espera um minuto e tenta outra vez.',
  db_not_configured: 'A nuvem ainda não está ligada neste servidor.',
  db_unavailable: 'A nuvem não respondeu agora. A aldeia continua guardada neste aparelho — tenta outra vez.',
  forbidden_origin: 'Este endereço não foi aceite pelo servidor. Abre village-history.vercel.app e tenta outra vez.',
}

async function accountCall(body: Record<string, unknown>): Promise<AccountOutcome> {
  // Uma repetição em soluço de rede/502: o registo no servidor é
  // idempotente, por isso repetir não cria contas duplicadas.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 25_000)
      let res: Response
      try {
        res = await apiFetch('/api/conta', {
          method: 'POST', body: JSON.stringify(body), signal: controller.signal,
        })
      } finally {
        clearTimeout(timer)
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean; error?: string; userId?: unknown; token?: unknown
        email?: unknown; villageId?: unknown; recoveryCode?: unknown
        alreadyRegistered?: unknown; lang?: unknown
      }
      if (!res.ok || data.ok !== true ||
          typeof data.userId !== 'string' || typeof data.token !== 'string') {
        if (attempt === 0 && [502, 503, 504].includes(res.status)) {
          await new Promise((resolve) => setTimeout(resolve, 800))
          continue
        }
        return {
          kind: 'error',
          message: ACCOUNT_ERRORS[data.error ?? ''] ??
            'Não consegui falar com a nuvem. Tenta outra vez.',
        }
      }
      const identity: CloudIdentity = {
        userId: data.userId,
        token: data.token,
        villageId: typeof data.villageId === 'string' ? data.villageId : null,
        email: typeof data.email === 'string' ? data.email : null,
        lang: normalizeAccountLang(data.lang),
      }
      storeIdentity(identity)
      return {
        kind: 'ok',
        result: {
          identity,
          recoveryCode: typeof data.recoveryCode === 'string' ? data.recoveryCode : undefined,
          alreadyRegistered: data.alreadyRegistered === true,
        },
      }
    } catch {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 800))
        continue
      }
      return { kind: 'error', message: 'Sem ligação à nuvem. Verifica a internet e tenta outra vez.' }
    }
  }
  return { kind: 'error', message: 'Sem ligação à nuvem. Tenta outra vez.' }
}

/** Cria conta; com a identidade atual, a aldeia deste aparelho migra para ela. */
export function registerAccount(
  email: string, password: string, current: CloudIdentity | null, lang?: AccountLang,
): Promise<AccountOutcome> {
  return accountCall({
    action: 'registar', email, password,
    ...(lang ? { lang } : {}),
    ...(current ? { userId: current.userId, token: current.token } : {}),
  })
}

export async function fetchAccountLang(identity: CloudIdentity): Promise<AccountLang | null> {
  try {
    const res = await apiFetch('/api/conta', {
      method: 'POST', body: JSON.stringify({ action: 'estado', token: identity.token }),
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => ({}))) as { lang?: unknown }
    return normalizeAccountLang(data.lang)
  } catch {
    return null
  }
}

export async function saveAccountLang(identity: CloudIdentity, lang: AccountLang): Promise<boolean> {
  try {
    const res = await apiFetch('/api/conta', {
      method: 'POST', body: JSON.stringify({ action: 'idioma', token: identity.token, lang }),
    })
    return res.ok
  } catch {
    return false
  }
}

export function loginAccount(
  email: string, password: string, current: CloudIdentity | null,
): Promise<AccountOutcome> {
  return accountCall({
    action: 'entrar', email, password,
    ...(current && !current.email
      ? { claimUserId: current.userId, claimToken: current.token } : {}),
  })
}

export function recoverAccount(
  email: string, recoveryCode: string, password: string,
): Promise<AccountOutcome> {
  return accountCall({ action: 'recuperar', email, recoveryCode, password })
}

/** Fecha a sessão deste aparelho; a aldeia continua guardada localmente. */
export async function logoutAccount(identity: CloudIdentity): Promise<void> {
  try {
    await apiFetch('/api/conta', {
      method: 'POST', body: JSON.stringify({ action: 'sair', token: identity.token }),
    })
  } catch { /* sessão expira sozinha no servidor */ }
  storeIdentity({ ...identity, email: null })
}
