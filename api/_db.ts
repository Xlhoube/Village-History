// Aldeia Viva — rede multi-aldeia (Neon Postgres via HTTP, sem driver).
//
// A DATABASE_URL vive só nas Environment Variables da Vercel: nunca é
// devolvida em respostas nem registada em logs. Falamos com o Neon pelo
// endpoint HTTP do driver serverless (POST https://api.<região>/sql com
// o header Neon-Connection-String), por isso não é preciso dependência
// nova nem sockets TCP.
//
// Identidade: cada aparelho gera um token secreto (guardado localmente).
// No servidor guardamos só o SHA-256 do token, associado ao utilizador e
// à aldeia. Quem tiver o «código de ligação» (id da aldeia + token) pode
// continuar a mesma aldeia noutro aparelho — é a chave, trata-se como tal.
//
// Sem DATABASE_URL, tudo devolve configured:false e a app fica local.

import { createHash, timingSafeEqual } from 'node:crypto'
import { isRecord, type EnvLike } from './_brain.js'

export const MAX_CLOUD_STATE_BYTES = 3 * 1024 * 1024
export const BIOMES = ['costa', 'montanha', 'planicie', 'floresta'] as const
export type CloudBiome = (typeof BIOMES)[number]

function processEnv(): EnvLike {
  const proc = (globalThis as { process?: { env?: EnvLike } }).process
  return proc?.env ?? {}
}

export function databaseUrl(env: EnvLike = processEnv()): string | null {
  const url = env.DATABASE_URL?.trim()
  if (!url || !/^postgres(ql)?:\/\//.test(url)) return null
  return url
}

export function isDbConfigured(env: EnvLike = processEnv()): boolean {
  return databaseUrl(env) !== null
}

/** Endpoint HTTP do Neon: primeira label do host -> "api". */
export function neonSqlEndpoint(connectionString: string): string {
  const host = new URL(connectionString).host
  const labels = host.split('.')
  labels[0] = 'api'
  return `https://${labels.join('.')}/sql`
}

export interface SqlResult {
  rows: Record<string, unknown>[]
}

export type SqlRunner = (query: string, params?: unknown[]) => Promise<SqlResult>

/** Runner real (fetch). Lança em erro HTTP/SQL — o handler traduz p/ 502. */
export function neonRunner(env: EnvLike = processEnv()): SqlRunner | null {
  const url = databaseUrl(env)
  if (!url) return null
  const endpoint = neonSqlEndpoint(url)
  const attempt = async (query: string, params: unknown[]): Promise<SqlResult> => {
    const controller = new AbortController()
    // O compute do Neon dorme após inatividade: acordar pode demorar.
    const timer = setTimeout(() => controller.abort(), 20_000)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Neon-Connection-String': url,
        },
        body: JSON.stringify({ query, params }),
        signal: controller.signal,
      })
      if (!res.ok) throw new Error(`neon_http_${res.status}`)
      const data = (await res.json()) as { rows?: Record<string, unknown>[] }
      return { rows: Array.isArray(data.rows) ? data.rows : [] }
    } finally {
      clearTimeout(timer)
    }
  }
  return async (query, params = []) => {
    try {
      return await attempt(query, params)
    } catch {
      // Uma repetição: cobre o acordar do compute e soluços de rede.
      return attempt(query, params)
    }
  }
}

// ---------------------------------------------------------------------------
// Esquema (criado preguiçosamente, uma vez por processo)
// ---------------------------------------------------------------------------

export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS utilizadores (
     id TEXT PRIMARY KEY,
     token_hash TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS aldeias (
     id TEXT PRIMARY KEY,
     owner_id TEXT NOT NULL REFERENCES utilizadores(id),
     name TEXT NOT NULL,
     biome TEXT NOT NULL,
     population INT NOT NULL DEFAULT 0,
     layout_seed BIGINT,
     layout_fingerprint TEXT,
     specialties JSONB NOT NULL DEFAULT '[]'::jsonb,
     lacks JSONB NOT NULL DEFAULT '[]'::jsonb,
     state JSONB NOT NULL,
     public_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
     revision INT NOT NULL DEFAULT 1,
     total_ticks BIGINT NOT NULL DEFAULT 0,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `ALTER TABLE aldeias ADD COLUMN IF NOT EXISTS demonym TEXT`,
  // Simulação no servidor (sempre ativa, sem interruptor): o servidor
  // avança todas as aldeias 1 dia/hora real mesmo com a app fechada. O lock
  // (token+expiração) e a revisão impedem avanço a dobrar quando um
  // aparelho grava ao mesmo tempo; last_real_ts é a âncora real do
  // estado, para escolher candidatas sem ler o estado inteiro.
  `ALTER TABLE aldeias ADD COLUMN IF NOT EXISTS server_sim_enabled BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE aldeias ALTER COLUMN server_sim_enabled SET DEFAULT true`,
  `ALTER TABLE aldeias ADD COLUMN IF NOT EXISTS sim_lock_token TEXT`,
  `ALTER TABLE aldeias ADD COLUMN IF NOT EXISTS sim_lock_until TIMESTAMPTZ`,
  `ALTER TABLE aldeias ADD COLUMN IF NOT EXISTS last_server_sim_at TIMESTAMPTZ`,
  `ALTER TABLE aldeias ADD COLUMN IF NOT EXISTS last_real_ts BIGINT`,
  `CREATE INDEX IF NOT EXISTS aldeias_updated_idx ON aldeias (updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS aldeias_server_sim_idx
     ON aldeias (server_sim_enabled, last_real_ts)`,
  // Trocas entre aldeias reais: comércio, migrações e ideias.
  // O payload é validado no servidor (bens/quantidades/preço/limites);
  // só a aldeia recetora (com o seu token) confirma ou recusa.
  `CREATE TABLE IF NOT EXISTS trocas (
     id TEXT PRIMARY KEY,
     from_village TEXT NOT NULL REFERENCES aldeias(id),
     to_village TEXT NOT NULL REFERENCES aldeias(id),
     kind TEXT NOT NULL,
     payload JSONB NOT NULL DEFAULT '{}'::jsonb,
     status TEXT NOT NULL DEFAULT 'pendente',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     resolved_at TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS trocas_to_idx ON trocas (to_village, status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS trocas_from_idx ON trocas (from_village, created_at DESC)`,
  // Web Push: par VAPID gerado pelo servidor quando não há env vars
  // (a chave privada nunca sai daqui) + subscrições por aparelho/aldeia.
  `CREATE TABLE IF NOT EXISTS push_config (
     id INT PRIMARY KEY CHECK (id = 1),
     public_key TEXT NOT NULL,
     private_key TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
     endpoint_hash TEXT PRIMARY KEY,
     village_id TEXT NOT NULL,
     user_id TEXT,
     endpoint TEXT NOT NULL,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS push_subs_village_idx ON push_subscriptions (village_id)`,
  // Registo de envios: dedupe (mesmo evento 1x) + janela anti-spam.
  `CREATE TABLE IF NOT EXISTS push_log (
     village_id TEXT NOT NULL,
     dedupe_key TEXT NOT NULL,
     sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (village_id, dedupe_key)
   )`,
  `CREATE INDEX IF NOT EXISTS push_log_village_idx ON push_log (village_id, sent_at DESC)`,
  // Conta simples (email + palavra-passe): colunas na conta existente,
  // para a aldeia atual migrar sem mudar de dono. Só hashes guardados.
  `ALTER TABLE utilizadores ADD COLUMN IF NOT EXISTS email TEXT`,
  `ALTER TABLE utilizadores ADD COLUMN IF NOT EXISTS password_hash TEXT`,
  `ALTER TABLE utilizadores ADD COLUMN IF NOT EXISTS recovery_hash TEXT`,
  `ALTER TABLE utilizadores ADD COLUMN IF NOT EXISTS lang TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS utilizadores_email_idx
     ON utilizadores (lower(email)) WHERE email IS NOT NULL`,
  // Sessões de login por aparelho (só o hash do token; validade longa).
  `CREATE TABLE IF NOT EXISTS sessoes (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES utilizadores(id),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     expires_at TIMESTAMPTZ NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS sessoes_user_idx ON sessoes (user_id)`,
]

let schemaReady: Promise<void> | null = null

export function ensureSchema(run: SqlRunner): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const stmt of SCHEMA_STATEMENTS) await run(stmt)
    })().catch((err) => {
      schemaReady = null // próxima tentativa volta a tentar
      throw err
    })
  }
  return schemaReady
}

/** Só para testes. */
export function __resetSchemaForTests(): void {
  schemaReady = null
}

// ---------------------------------------------------------------------------
// Token / identidade
// ---------------------------------------------------------------------------

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function tokenMatches(token: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashToken(token), 'utf8')
  const expected = Buffer.from(expectedHash, 'utf8')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

const ID_RE = /^[a-zA-Z0-9_-]{6,80}$/
const TOKEN_RE = /^[a-zA-Z0-9_-]{24,128}$/

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_RE.test(value)
}

export function isValidToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value)
}

// ---------------------------------------------------------------------------
// Validação do estado enviado (defensiva, como no import local)
// ---------------------------------------------------------------------------

export interface CloudSaveInput {
  userId: string
  villageId: string
  token: string
  baseRevision: number | null
  state: Record<string, unknown>
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** Forma mínima de um WorldState; rejeita lixo sem inspecionar tudo. */
export function isPlausibleWorldState(data: unknown): data is Record<string, unknown> {
  if (!isRecord(data)) return false
  if (!isRecord(data.clock) || !isRecord(data.config) || !isRecord(data.weather)) return false
  if (!isFiniteNumber(data.clock.totalTicks) || data.clock.totalTicks < 0) return false
  if (typeof data.villageName !== 'string' || !data.villageName.trim()) return false
  for (const key of ['locations', 'services', 'residents', 'diary'] as const) {
    if (!Array.isArray(data[key])) return false
  }
  if ((data.residents as unknown[]).length > 500) return false
  if ((data.services as unknown[]).length > 200) return false
  if ((data.locations as unknown[]).length > 500) return false
  if ((data.diary as unknown[]).length > 20000) return false
  return (data.residents as unknown[]).every(
    (r) => isRecord(r) && typeof r.id === 'string' && typeof r.name === 'string' &&
      isFiniteNumber(r.age) && isFiniteNumber(r.money),
  )
}

export function parseSaveInput(body: Record<string, unknown>): CloudSaveInput | null {
  const { userId, villageId, token, baseRevision, state } = body
  if (!isValidId(userId) || !isValidId(villageId) || !isValidToken(token)) return null
  if (!isPlausibleWorldState(state)) return null
  if (JSON.stringify(state).length > MAX_CLOUD_STATE_BYTES) return null
  return {
    userId, villageId, token,
    baseRevision: isFiniteNumber(baseRevision) ? Math.floor(baseRevision) : null,
    state,
  }
}

// ---------------------------------------------------------------------------
// Resumo público + snapshot de visita (só leitura, sem dados sensíveis)
// ---------------------------------------------------------------------------

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function cleanStringList(value: unknown, maxItems = 6, maxLen = 40): string[] {
  if (!Array.isArray(value)) return []
  return value.map((v) => cleanText(v, maxLen)).filter(Boolean).slice(0, maxItems)
}

export interface VillageSummary {
  id: string
  name: string
  biome: CloudBiome
  population: number
  demonym: string | null
  specialties: string[]
  lacks: string[]
  layoutFingerprint: string | null
  totalTicks: number
  updatedAt: string | null
}

export function biomeOf(state: Record<string, unknown>): CloudBiome {
  const profile = isRecord(state.villageProfile) ? state.villageProfile : null
  const biome = profile?.biome ?? (isRecord(state.config) ? state.config.biome : undefined)
  return (BIOMES as readonly string[]).includes(biome as string) ? (biome as CloudBiome) : 'costa'
}

export function populationOf(state: Record<string, unknown>): number {
  if (!Array.isArray(state.residents)) return 0
  return state.residents.filter(
    (r) => isRecord(r) && r.alive !== false && !r.emigrated,
  ).length
}

/**
 * O que um visitante pode ver: mapa (locais), mural e jornal.
 * Nada de dinheiro, memórias, relações ou estado completo.
 */
export function publicSnapshot(state: Record<string, unknown>): Record<string, unknown> {
  const profile = isRecord(state.villageProfile) ? state.villageProfile : {}
  const services = (Array.isArray(state.services) ? state.services : []).filter(isRecord)
  const locations = (Array.isArray(state.locations) ? state.locations : [])
    .filter(isRecord)
    .slice(0, 200)
    .map((l) => {
      const svc = services.find((sv) => sv.id === l.serviceId || sv.locationId === l.id)
      return {
        id: cleanText(l.id, 60), name: cleanText(l.name, 60), type: cleanText(l.type, 30),
        x: isFiniteNumber(l.x) ? l.x : 0, y: isFiniteNumber(l.y) ? l.y : 0,
        w: isFiniteNumber(l.w) ? l.w : 2, h: isFiniteNumber(l.h) ? l.h : 2,
        doorX: isFiniteNumber(l.doorX) ? l.doorX : 0, doorY: isFiniteNumber(l.doorY) ? l.doorY : 0,
        isOutdoor: l.isOutdoor === true,
        open: svc ? svc.isOpen === true && svc.permanentlyClosed !== true : null,
        ...(typeof l.housingKind === 'string' ? { housingKind: cleanText(l.housingKind, 20) } : {}),
        ...(isFiniteNumber(l.floors) ? { floors: l.floors } : {}),
        ...(isFiniteNumber(l.units) ? { units: l.units } : {}),
        ...(typeof l.facadeColor === 'string' ? { facadeColor: cleanText(l.facadeColor, 30) } : {}),
      }
    })
  // Habitantes como no mapa da própria aldeia (nome, sítio, ação) —
  // sem dinheiro, memórias ou relações.
  const residents = (Array.isArray(state.residents) ? state.residents : [])
    .filter(isRecord)
    .filter((r) => r.alive !== false && !r.emigrated)
    .slice(0, 120)
    .map((r) => ({
      id: cleanText(r.id, 60),
      name: cleanText(r.firstName, 40) || cleanText(r.name, 40).split(' ')[0],
      x: isFiniteNumber(r.x) ? r.x : 0, y: isFiniteNumber(r.y) ? r.y : 0,
      gender: cleanText(r.gender, 4), age: isFiniteNumber(r.age) ? r.age : 30,
      action: cleanText(r.currentAction, 80), status: cleanText(r.statusIcon, 8),
      president: typeof state.juntaPresidentId === 'string' && r.id === state.juntaPresidentId,
    }))
  const clock = isRecord(state.clock) ? state.clock : {}
  const weatherRec = isRecord(state.weather) ? state.weather : {}
  // Tempo da aldeia desde a fundação: «1ª Gen, dia 1 ano 1»
  const totalDays = Math.floor(Math.max(0, isFiniteNumber(clock.totalTicks) ? clock.totalTicks : 0) / 24)
  const yearsSince = Math.floor(totalDays / 365) + 1
  const dayInYear = (totalDays % 365) + 1
  const generation = `${Math.floor((yearsSince - 1) / 25) + 1}ª Gen, dia ${dayInYear} ano ${((yearsSince - 1) % 25) + 1}`
  const wallPosts = (Array.isArray(state.wallPosts) ? state.wallPosts : [])
    .filter(isRecord)
    .slice(0, 30)
    .map((p) => ({
      author: cleanText(p.residentName, 60),
      text: cleanText(p.text, 400),
      likes: isFiniteNumber(p.likes) ? Math.max(0, Math.floor(p.likes)) : 0,
    }))
    .filter((p) => p.author && p.text)
  const paper = Array.isArray(state.newspapers) && isRecord(state.newspapers[0])
    ? state.newspapers[0]
    : null
  return {
    id: cleanText(profile.id, 80),
    name: cleanText(state.villageName, 60),
    biome: biomeOf(state),
    population: populationOf(state),
    demonym: cleanText(profile.demonym, 40) || null,
    specialties: cleanStringList(profile.specialties),
    lacks: cleanStringList(profile.lacks),
    layoutSeed: isFiniteNumber(profile.layoutSeed) ? profile.layoutSeed : null,
    layoutFingerprint: cleanText(profile.layoutFingerprint, 80) || null,
    locations,
    residents,
    hour: isFiniteNumber(clock.hour) ? clock.hour : 10,
    phase: cleanText(clock.dayPhase, 20) || 'manha',
    weather: cleanText(weatherRec.condition, 20) || 'sol',
    generation,
    wallPosts,
    newspaper: paper
      ? {
          headline: cleanText(paper.leadHeadline, 200),
          lines: [
            cleanText(paper.leadBody, 600),
            ...cleanStringList(paper.highlights, 5, 200),
          ].filter(Boolean),
        }
      : { headline: 'Ainda sem Gazeta nesta aldeia.', lines: [] },
  }
}

export function summaryFromRow(row: Record<string, unknown>): VillageSummary {
  const biome = (BIOMES as readonly string[]).includes(row.biome as string)
    ? (row.biome as CloudBiome)
    : 'costa'
  return {
    id: cleanText(row.id, 80),
    name: cleanText(row.name, 60),
    biome,
    population: isFiniteNumber(row.population) ? row.population : Number(row.population) || 0,
    demonym: cleanText(row.demonym, 40) || null,
    specialties: cleanStringList(row.specialties),
    lacks: cleanStringList(row.lacks),
    layoutFingerprint: cleanText(row.layout_fingerprint, 80) || null,
    totalTicks: isFiniteNumber(row.total_ticks) ? row.total_ticks : Number(row.total_ticks) || 0,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  }
}
