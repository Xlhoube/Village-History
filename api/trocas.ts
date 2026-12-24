// Aldeia Viva — /api/trocas (interação entre aldeias reais, Neon)
//
// GET  /api/trocas?villageId=<id>            (header x-village-token)
//      -> { configured, incoming: [pendentes], outgoing: [recentes] }
// POST /api/trocas { action:'propor', userId, villageId, token, exchange }
//      -> valida remetente (token), destino real e payload; cria pendente
// POST /api/trocas { action:'confirmar'|'recusar', villageId, token, exchangeId }
//      -> só a recetora resolve; consentimento fica registado
//
// Segurança: origem verificada, rate limit, bens/quantidades/preço com
// tetos, limites diários por par e por aldeia, texto limpo, retrato de
// migrante com teto de tamanho e campos mínimos. Sem DATABASE_URL:
// configured:false e a app usa as vizinhas procedurais.

import { randomUUID } from 'node:crypto'
import {
  clientIp, getBrainConfig, headerValue, isRecord, isRequestAllowed,
  RateLimiter, readJsonBody, sendJson,
  type ApiRequest, type ApiResponse,
} from './_brain.js'
import {
  ensureSchema, isDbConfigured, isValidId, isValidToken, neonRunner,
  type SqlRunner,
} from './_db.js'
import { notifyVillageExchange } from './_push.js'
import { tokenAuthorized } from './_auth.js'

const rateLimiter = new RateLimiter()
const READ_LIMIT_PER_MIN = 60
const WRITE_LIMIT_PER_MIN = 30

export const EXCHANGE_KINDS = ['comercio', 'migracao', 'ideia'] as const
export const KNOWN_GOODS = [
  'peixe', 'marisco', 'sal', 'turismo', 'queijo', 'leite', 'lã',
  'cereais', 'hortícolas', 'azeite', 'madeira', 'cogumelos', 'mel',
] as const
export const MAX_QUANTITY = 60
export const MAX_PRICE = 900
export const MAX_PENDING_PER_PAIR = 5
export const MAX_PROPOSALS_PER_DAY = 12

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export interface ExchangeInput {
  kind: (typeof EXCHANGE_KINDS)[number]
  toVillageId: string
  payload: Record<string, unknown>
}

/** Valida e limpa uma proposta; null = inválida. */
export function parseExchangeInput(raw: unknown): ExchangeInput | null {
  if (!isRecord(raw)) return null
  const kind = raw.kind as (typeof EXCHANGE_KINDS)[number]
  if (!(EXCHANGE_KINDS as readonly string[]).includes(kind)) return null
  if (!isValidId(raw.toVillageId)) return null

  if (kind === 'comercio') {
    const good = cleanText(raw.good, 30)
    if (!(KNOWN_GOODS as readonly string[]).includes(good)) return null
    if (!isFiniteNumber(raw.quantity) || !isFiniteNumber(raw.price)) return null
    const quantity = Math.floor(raw.quantity)
    const price = Math.round(raw.price)
    if (quantity < 1 || quantity > MAX_QUANTITY) return null
    if (price < 1 || price > MAX_PRICE) return null
    const transport = ['comboio', 'barco', 'autocarro', 'carrinha'].includes(raw.transport as string)
      ? raw.transport : 'carrinha'
    return {
      kind, toVillageId: raw.toVillageId,
      payload: { good, quantity, price, transport },
    }
  }

  if (kind === 'migracao') {
    const resident = raw.resident
    if (!isRecord(resident)) return null
    if (typeof resident.id !== 'string' || typeof resident.name !== 'string') return null
    if (!isFiniteNumber(resident.age) || resident.age < 18 || resident.age > 70) return null
    if (!isFiniteNumber(resident.money) || resident.money < 0 || resident.money > 100000) return null
    if (JSON.stringify(resident).length > 60_000) return null
    // Sem campos perigosos/objetos estranhos: só dados do residente.
    const transport = ['comboio', 'barco', 'autocarro', 'carrinha'].includes(raw.transport as string)
      ? raw.transport : 'carrinha'
    return {
      kind, toVillageId: raw.toVillageId,
      payload: { resident, transport },
    }
  }

  // ideia
  const text = cleanText(raw.text, 300)
  if (text.length < 8) return null
  return {
    kind, toVillageId: raw.toVillageId,
    payload: { text, authorName: cleanText(raw.authorName, 60) },
  }
}

interface VillageAuth { id: string; name: string; biome: string; tokenHash: string }

async function villageWithToken(
  run: SqlRunner, villageId: string, token: string,
): Promise<VillageAuth | null> {
  const { rows } = await run(
    `SELECT a.id, a.name, a.biome, a.owner_id, u.token_hash
       FROM aldeias a JOIN utilizadores u ON u.id = a.owner_id
      WHERE a.id = $1`,
    [villageId],
  )
  const row = rows[0]
  if (!row || typeof row.token_hash !== 'string') return null
  if (!(await tokenAuthorized(run, String(row.owner_id ?? ''), token, row.token_hash))) return null
  return {
    id: String(row.id), name: String(row.name ?? ''),
    biome: String(row.biome ?? 'costa'), tokenHash: row.token_hash,
  }
}

function exchangeFromRow(row: Record<string, unknown>): Record<string, unknown> {
  const payload = isRecord(row.payload) ? row.payload : {}
  return {
    id: String(row.id),
    kind: String(row.kind),
    status: String(row.status ?? 'pendente'),
    fromVillageId: String(row.from_village),
    fromVillageName: String(row.from_name ?? ''),
    fromBiome: String(row.from_biome ?? 'costa'),
    toVillageId: String(row.to_village),
    toVillageName: String(row.to_name ?? ''),
    ...payload,
    createdAt: typeof row.created_at === 'string' ? row.created_at : null,
  }
}

async function handleList(
  run: SqlRunner, req: ApiRequest, res: ApiResponse, villageId: string,
): Promise<void> {
  const token = headerValue(req, 'x-village-token')
  if (!isValidToken(token)) {
    sendJson(res, 401, { ok: false, configured: true, error: 'token_required' })
    return
  }
  const me = await villageWithToken(run, villageId, token)
  if (!me) {
    sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
    return
  }
  const incoming = await run(
    `SELECT t.id, t.kind, t.payload, t.status, t.from_village, t.to_village,
            t.created_at, f.name AS from_name, f.biome AS from_biome,
            d.name AS to_name
       FROM trocas t
       JOIN aldeias f ON f.id = t.from_village
       JOIN aldeias d ON d.id = t.to_village
      WHERE t.to_village = $1 AND t.status = 'pendente'
      ORDER BY t.created_at ASC LIMIT 20`,
    [villageId],
  )
  const outgoing = await run(
    `SELECT t.id, t.kind, t.payload, t.status, t.from_village, t.to_village,
            t.created_at, f.name AS from_name, f.biome AS from_biome,
            d.name AS to_name
       FROM trocas t
       JOIN aldeias f ON f.id = t.from_village
       JOIN aldeias d ON d.id = t.to_village
      WHERE t.from_village = $1
      ORDER BY t.created_at DESC LIMIT 20`,
    [villageId],
  )
  sendJson(res, 200, {
    ok: true, configured: true,
    incoming: incoming.rows.map(exchangeFromRow),
    outgoing: outgoing.rows.map(exchangeFromRow),
  })
}

async function handlePropose(
  run: SqlRunner, req: ApiRequest, res: ApiResponse,
): Promise<void> {
  const body = readJsonBody(req, 128_000)
  if (!body) {
    sendJson(res, 413, { ok: false, configured: true, error: 'body_too_large_or_invalid' })
    return
  }
  const { villageId, token } = body
  if (!isValidId(villageId) || !isValidToken(token)) {
    sendJson(res, 400, { ok: false, configured: true, error: 'invalid_proposal' })
    return
  }
  const input = parseExchangeInput(body.exchange)
  if (!input || input.toVillageId === villageId) {
    sendJson(res, 400, { ok: false, configured: true, error: 'invalid_exchange' })
    return
  }
  const me = await villageWithToken(run, villageId, token)
  if (!me) {
    sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
    return
  }
  const target = (await run(
    `SELECT id, name, biome FROM aldeias WHERE id = $1`, [input.toVillageId],
  )).rows[0]
  if (!target) {
    sendJson(res, 404, { ok: false, configured: true, error: 'target_not_found' })
    return
  }
  // Limites: pendentes por par e propostas por dia (anti-spam).
  const pending = (await run(
    `SELECT COUNT(*) AS n FROM trocas
      WHERE from_village = $1 AND to_village = $2 AND status = 'pendente'`,
    [villageId, input.toVillageId],
  )).rows[0]
  if (Number(pending?.n ?? 0) >= MAX_PENDING_PER_PAIR) {
    sendJson(res, 429, { ok: false, configured: true, error: 'too_many_pending' })
    return
  }
  const today = (await run(
    `SELECT COUNT(*) AS n FROM trocas
      WHERE from_village = $1 AND created_at > now() - interval '1 day'`,
    [villageId],
  )).rows[0]
  if (Number(today?.n ?? 0) >= MAX_PROPOSALS_PER_DAY) {
    sendJson(res, 429, { ok: false, configured: true, error: 'daily_limit' })
    return
  }
  // Migração: no máximo 1 pendente por aldeia de origem.
  if (input.kind === 'migracao') {
    const mig = (await run(
      `SELECT COUNT(*) AS n FROM trocas
        WHERE from_village = $1 AND kind = 'migracao' AND status = 'pendente'`,
      [villageId],
    )).rows[0]
    if (Number(mig?.n ?? 0) >= 1) {
      sendJson(res, 429, { ok: false, configured: true, error: 'migration_pending' })
      return
    }
  }

  const id = `troca_${randomUUID().replace(/-/g, '').slice(0, 24)}`
  await run(
    `INSERT INTO trocas (id, from_village, to_village, kind, payload)
     VALUES ($1,$2,$3,$4,$5::jsonb)`,
    [id, villageId, input.toVillageId, input.kind, JSON.stringify(input.payload)],
  )
  // A recetora pode estar com a app fechada: push de servidor avisa-a.
  await notifyVillageExchange(run, input.toVillageId, me.name, input.kind, id)
  sendJson(res, 200, {
    ok: true, configured: true, exchangeId: id,
    toVillageName: String(target.name ?? ''),
  })
}

async function handleResolve(
  run: SqlRunner, req: ApiRequest, res: ApiResponse,
  action: 'confirmar' | 'recusar',
): Promise<void> {
  const body = readJsonBody(req, 16_384)
  if (!body) {
    sendJson(res, 413, { ok: false, configured: true, error: 'body_too_large_or_invalid' })
    return
  }
  const { villageId, token, exchangeId } = body
  if (!isValidId(villageId) || !isValidToken(token) ||
      typeof exchangeId !== 'string' || !/^[a-zA-Z0-9_-]{6,80}$/.test(exchangeId)) {
    sendJson(res, 400, { ok: false, configured: true, error: 'invalid_resolve' })
    return
  }
  const me = await villageWithToken(run, villageId, token)
  if (!me) {
    sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
    return
  }
  const status = action === 'confirmar' ? 'entregue' : 'recusada'
  const { rows } = await run(
    `UPDATE trocas SET status = $1, resolved_at = now()
      WHERE id = $2 AND to_village = $3 AND status = 'pendente'
      RETURNING id`,
    [status, exchangeId, villageId],
  )
  if (rows.length === 0) {
    sendJson(res, 404, { ok: false, configured: true, error: 'not_pending' })
    return
  }
  sendJson(res, 200, { ok: true, configured: true, exchangeId, status })
}

export async function handleTrocas(
  req: ApiRequest, res: ApiResponse, runOverride?: SqlRunner | null,
): Promise<void> {
  const config = getBrainConfig()
  if (!isRequestAllowed(req, config)) {
    sendJson(res, 403, { ok: false, error: 'forbidden_origin' })
    return
  }
  const run = runOverride !== undefined ? runOverride : neonRunner()
  if (!run || (runOverride === undefined && !isDbConfigured())) {
    if (req.method === 'GET') {
      sendJson(res, 200, { ok: true, configured: false, incoming: [], outgoing: [] })
    } else {
      sendJson(res, 200, { ok: false, configured: false, error: 'db_not_configured' })
    }
    return
  }

  const isWrite = req.method === 'POST'
  if (!rateLimiter.allow(
    `${clientIp(req)}:trocas:${isWrite ? 'w' : 'r'}`,
    isWrite ? WRITE_LIMIT_PER_MIN : READ_LIMIT_PER_MIN,
  )) {
    sendJson(res, 429, { ok: false, configured: true, error: 'rate_limited' })
    return
  }

  try {
    await ensureSchema(run)
    const url = new URL(
      typeof (req as unknown as { url?: string }).url === 'string'
        ? (req as unknown as { url: string }).url : '/api/trocas',
      'http://aldeia.local',
    )
    if (req.method === 'GET') {
      const villageId = url.searchParams.get('villageId')
      if (!villageId || !isValidId(villageId)) {
        sendJson(res, 400, { ok: false, configured: true, error: 'invalid_id' })
        return
      }
      await handleList(run, req, res, villageId)
      return
    }
    if (req.method === 'POST') {
      // Espiar a ação sem consumir o body duas vezes: readJsonBody lê
      // de req.body já parseado pela Vercel.
      const peek = isRecord(req.body) ? req.body : null
      const action = peek?.action
      if (action === 'propor') await handlePropose(run, req, res)
      else if (action === 'confirmar' || action === 'recusar') {
        await handleResolve(run, req, res, action)
      } else {
        sendJson(res, 400, { ok: false, configured: true, error: 'invalid_action' })
      }
      return
    }
    sendJson(res, 405, { ok: false, configured: true, error: 'method_not_allowed' })
  } catch {
    sendJson(res, 502, { ok: false, configured: true, error: 'db_unavailable' })
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleTrocas(req, res)
}
