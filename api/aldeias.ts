// Aldeia Viva — /api/aldeias (rede multi-aldeia, Neon)
//
// GET  /api/aldeias                 -> { configured, villages: [resumos] }
// GET  /api/aldeias?id=<id>         -> { configured, village: snapshot público }
// GET  /api/aldeias?id=<id>&full=1  -> estado completo (header x-village-token)
// POST /api/aldeias { userId, villageId, token, baseRevision, state }
//      -> guarda/atualiza a aldeia (cria utilizador+aldeia na 1.ª vez;
//         depois exige o mesmo token). 409 se outro aparelho gravou
//         entretanto uma revisão mais recente com mais progresso.
//
// Segurança: mesma verificação de origem da API de IA, rate limit por IP,
// validação defensiva do estado, teto de tamanho, token só em hash.
// Sem DATABASE_URL: configured:false e a app continua 100% local.

import {
  clientIp,
  getBrainConfig,
  headerValue,
  isRequestAllowed,
  RateLimiter,
  readJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './_brain.js'
import {
  biomeOf,
  ensureSchema,
  hashToken,
  isDbConfigured,
  isValidId,
  isValidToken,
  MAX_CLOUD_STATE_BYTES,
  neonRunner,
  parseSaveInput,
  populationOf,
  publicSnapshot,
  summaryFromRow,
  type SqlRunner,
} from './_db.js'
import { notifyVillageDiaryEvents } from './_push.js'
import { tokenAuthorized } from './_auth.js'

const rateLimiter = new RateLimiter()
const READ_LIMIT_PER_MIN = 60
const WRITE_LIMIT_PER_MIN = 30

interface VillageRow {
  id: string
  owner_id: string
  revision: number
  total_ticks: number
  state?: unknown
  public_snapshot?: unknown
  token_hash?: string
  diary_ids?: unknown
}

function asVillageRow(row: Record<string, unknown> | undefined): VillageRow | null {
  if (!row || typeof row.id !== 'string') return null
  return {
    id: row.id,
    owner_id: String(row.owner_id ?? ''),
    revision: Number(row.revision) || 0,
    total_ticks: Number(row.total_ticks) || 0,
    state: row.state,
    public_snapshot: row.public_snapshot,
    token_hash: typeof row.token_hash === 'string' ? row.token_hash : undefined,
    diary_ids: row.diary_ids,
  }
}

async function handleList(run: SqlRunner, res: ApiResponse): Promise<void> {
  const { rows } = await run(
    // Mostra todas as aldeias ativas na rede (incl. várias do mesmo utilizador).
    `SELECT id, name, biome, population, demonym, specialties, lacks,
            layout_fingerprint, total_ticks, updated_at
       FROM aldeias
      WHERE population >= 1
      ORDER BY updated_at DESC LIMIT 100`,
  )
  sendJson(res, 200, { ok: true, configured: true, villages: rows.map(summaryFromRow) })
}

async function handleListMine(run: SqlRunner, req: ApiRequest, res: ApiResponse): Promise<void> {
  const userId = headerValue(req, 'x-user-id')
  const token = headerValue(req, 'x-village-token')
  if (!isValidId(userId) || !isValidToken(token)) {
    sendJson(res, 401, { ok: false, configured: true, error: 'auth_required' })
    return
  }
  const userRow = (await run(
    `SELECT token_hash FROM utilizadores WHERE id = $1`,
    [userId],
  )).rows[0]
  const tokenHash = typeof userRow?.token_hash === 'string' ? userRow.token_hash : ''
  if (!tokenHash || !(await tokenAuthorized(run, userId, token, tokenHash))) {
    sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
    return
  }
  const { rows } = await run(
    `SELECT id, name, biome, population, demonym, specialties, lacks,
            layout_fingerprint, total_ticks, updated_at
       FROM aldeias
      WHERE owner_id = $1
      ORDER BY updated_at DESC LIMIT 30`,
    [userId],
  )
  sendJson(res, 200, { ok: true, configured: true, villages: rows.map(summaryFromRow) })
}

async function handleGetOne(
  run: SqlRunner, req: ApiRequest, res: ApiResponse, id: string, full: boolean,
): Promise<void> {
  if (!full) {
    const { rows } = await run(
      `SELECT public_snapshot, updated_at FROM aldeias WHERE id = $1`,
      [id],
    )
    const row = rows[0]
    if (!row) {
      sendJson(res, 404, { ok: false, configured: true, error: 'not_found' })
      return
    }
    sendJson(res, 200, {
      ok: true, configured: true,
      village: row.public_snapshot,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    })
    return
  }

  const token = headerValue(req, 'x-village-token')
  if (!isValidToken(token)) {
    sendJson(res, 401, { ok: false, configured: true, error: 'token_required' })
    return
  }
  const { rows } = await run(
    `SELECT a.id, a.owner_id, a.revision, a.total_ticks, a.state, u.token_hash
       FROM aldeias a JOIN utilizadores u ON u.id = a.owner_id
      WHERE a.id = $1`,
    [id],
  )
  const village = asVillageRow(rows[0])
  if (!village) {
    sendJson(res, 404, { ok: false, configured: true, error: 'not_found' })
    return
  }
  if (!village.token_hash ||
      !(await tokenAuthorized(run, village.owner_id, token, village.token_hash))) {
    sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
    return
  }
  sendJson(res, 200, {
    ok: true, configured: true,
    villageId: village.id, ownerId: village.owner_id,
    revision: village.revision, totalTicks: village.total_ticks,
    state: village.state,
  })
}

async function handleSave(run: SqlRunner, req: ApiRequest, res: ApiResponse): Promise<void> {
  const body = readJsonBody(req, MAX_CLOUD_STATE_BYTES + 65_536)
  if (!body) {
    sendJson(res, 413, { ok: false, configured: true, error: 'body_too_large_or_invalid' })
    return
  }
  const input = parseSaveInput(body)
  if (!input) {
    sendJson(res, 400, { ok: false, configured: true, error: 'invalid_save' })
    return
  }
  const { userId, villageId, token, baseRevision, state } = input
  const tokenHash = hashToken(token)
  const totalTicks = Math.floor((state.clock as { totalTicks: number }).totalTicks)

  const existing = asVillageRow((await run(
    `SELECT a.id, a.owner_id, a.revision, a.total_ticks, u.token_hash,
            (SELECT COALESCE(jsonb_agg(e->>'id'), '[]'::jsonb)
               FROM jsonb_array_elements(a.state->'diary') e) AS diary_ids
       FROM aldeias a JOIN utilizadores u ON u.id = a.owner_id
      WHERE a.id = $1`,
    [villageId],
  )).rows[0])

  if (existing) {
    if (!existing.token_hash ||
        !(await tokenAuthorized(run, existing.owner_id, token, existing.token_hash))) {
      sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
      return
    }
    // Outro aparelho (ou o servidor) gravou entretanto e
    // vai à frente ou empatado com outra história: não esmagar.
    // O aparelho recebe 409, adota a nuvem e continua daí — é o que
    // impede o mesmo período de avançar a dobrar nos dois lados.
    if (
      baseRevision !== null &&
      existing.revision > baseRevision &&
      existing.total_ticks >= totalTicks
    ) {
      sendJson(res, 409, {
        ok: false, configured: true, error: 'conflict',
        revision: existing.revision, totalTicks: existing.total_ticks,
      })
      return
    }
  } else {
    // Utilizador novo, ou o mesmo utilizador a fundar outra aldeia:
    // se o id já existe, o token tem de ser o mesmo.
    const user = (await run(
      `SELECT id, token_hash FROM utilizadores WHERE id = $1`, [userId],
    )).rows[0]
    if (user && typeof user.token_hash === 'string' &&
        !(await tokenAuthorized(run, userId, token, user.token_hash))) {
      sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
      return
    }
    if (!user) {
      await run(
        `INSERT INTO utilizadores (id, token_hash) VALUES ($1, $2)
         ON CONFLICT (id) DO NOTHING`,
        [userId, tokenHash],
      )
    }
  }

  const profile = (state.villageProfile ?? {}) as Record<string, unknown>
  const snapshot = publicSnapshot(state)
  const ownerId = existing?.owner_id ?? userId
  if (!existing) {
    const countRes = await run(
      `SELECT COUNT(*)::int AS cnt FROM aldeias WHERE owner_id = $1`,
      [ownerId],
    )
    if (Number(countRes.rows[0]?.cnt ?? 0) >= 2) {
      sendJson(res, 403, { ok: false, configured: true, error: 'max_villages_reached', maxVillages: 2 })
      return
    }
  }
  const { rows } = await run(
    `INSERT INTO aldeias
       (id, owner_id, name, biome, population, layout_seed, layout_fingerprint,
        specialties, lacks, state, public_snapshot, revision, total_ticks, updated_at, demonym,
        last_real_ts)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,1,$12,now(),$13,$14)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, biome = EXCLUDED.biome,
       population = EXCLUDED.population,
       layout_seed = EXCLUDED.layout_seed,
       layout_fingerprint = EXCLUDED.layout_fingerprint,
       specialties = EXCLUDED.specialties, lacks = EXCLUDED.lacks,
       state = EXCLUDED.state, public_snapshot = EXCLUDED.public_snapshot,
       revision = aldeias.revision + 1,
       total_ticks = EXCLUDED.total_ticks, updated_at = now(),
       demonym = EXCLUDED.demonym, last_real_ts = EXCLUDED.last_real_ts
     RETURNING revision`,
    [
      villageId,
      ownerId,
      String(state.villageName).slice(0, 60),
      biomeOf(state),
      populationOf(state),
      typeof profile.layoutSeed === 'number' ? Math.floor(profile.layoutSeed) : null,
      typeof profile.layoutFingerprint === 'string' ? profile.layoutFingerprint.slice(0, 80) : null,
      JSON.stringify(snapshot.specialties ?? []),
      JSON.stringify(snapshot.lacks ?? []),
      JSON.stringify(state),
      JSON.stringify(snapshot),
      totalTicks,
      typeof profile.demonym === 'string' ? profile.demonym.slice(0, 40) : null,
      // Âncora real do estado: candidata à simulação no servidor
      // (sempre ativa) quando estiver atrasada face ao relógio real.
      typeof state.lastRealTimestampMs === 'number' &&
        Number.isFinite(state.lastRealTimestampMs) && state.lastRealTimestampMs > 0
        ? Math.floor(state.lastRealTimestampMs)
        : null,
    ],
  )
  await run(
    `UPDATE utilizadores SET last_seen_at = now() WHERE id = $1`, [ownerId],
  ).catch(() => undefined)

  // Push de servidor: eventos especiais novos neste sync vão para as
  // subscrições da aldeia (telemóvel com a app fechada incluído).
  // Best-effort e com dedupe/anti-spam; 1.ª sincronização não notifica.
  if (existing && Array.isArray(existing.diary_ids)) {
    await notifyVillageDiaryEvents(
      run, villageId, String(state.villageName).slice(0, 60),
      new Set(existing.diary_ids.filter((x): x is string => typeof x === 'string')),
      state,
    )
  }

  sendJson(res, 200, {
    ok: true, configured: true,
    villageId, revision: Number(rows[0]?.revision) || (existing ? existing.revision + 1 : 1),
    totalTicks,
  })
}

export async function handleAldeias(
  req: ApiRequest, res: ApiResponse, runOverride?: SqlRunner | null,
): Promise<void> {
  const config = getBrainConfig()
  if (!isRequestAllowed(req, config)) {
    sendJson(res, 403, { ok: false, error: 'forbidden_origin' })
    return
  }
  const run = runOverride !== undefined ? runOverride : neonRunner()
  if (!run || (runOverride === undefined && !isDbConfigured())) {
    // Fallback local: a app sabe que a nuvem não está ligada e segue local.
    if (req.method === 'GET') {
      sendJson(res, 200, { ok: true, configured: false, villages: [] })
    } else {
      sendJson(res, 200, { ok: false, configured: false, error: 'db_not_configured' })
    }
    return
  }

  const isWrite = req.method === 'POST'
  if (!rateLimiter.allow(
    `${clientIp(req)}:${isWrite ? 'w' : 'r'}`,
    isWrite ? WRITE_LIMIT_PER_MIN : READ_LIMIT_PER_MIN,
  )) {
    sendJson(res, 429, { ok: false, configured: true, error: 'rate_limited' })
    return
  }

  try {
    await ensureSchema(run)
    if (req.method === 'GET') {
      const url = new URL(
        typeof (req as unknown as { url?: string }).url === 'string' ? (req as unknown as { url: string }).url : '/api/aldeias',
        'http://aldeia.local',
      )
      if (url.searchParams.get('mine') === '1') {
        await handleListMine(run, req, res)
        return
      }
      const id = url.searchParams.get('id')
      if (id) {
        if (!isValidId(id)) {
          sendJson(res, 400, { ok: false, configured: true, error: 'invalid_id' })
          return
        }
        await handleGetOne(run, req, res, id, url.searchParams.get('full') === '1')
      } else {
        await handleList(run, res)
      }
      return
    }
    if (req.method === 'POST') {
      await handleSave(run, req, res)
      return
    }
    if (req.method === 'DELETE') {
      // Apagar a própria aldeia da nuvem (exige o token do dono).
      const url = new URL(
        typeof (req as unknown as { url?: string }).url === 'string'
          ? (req as unknown as { url: string }).url : '/api/aldeias',
        'http://aldeia.local',
      )
      const id = url.searchParams.get('id')
      const token = headerValue(req, 'x-village-token')
      if (!id || !isValidId(id) || !isValidToken(token)) {
        sendJson(res, 400, { ok: false, configured: true, error: 'invalid_delete' })
        return
      }
      const village = asVillageRow((await run(
        `SELECT a.id, a.owner_id, a.revision, a.total_ticks, u.token_hash
           FROM aldeias a JOIN utilizadores u ON u.id = a.owner_id
          WHERE a.id = $1`, [id],
      )).rows[0])
      if (!village) {
        sendJson(res, 404, { ok: false, configured: true, error: 'not_found' })
        return
      }
      if (!village.token_hash ||
          !(await tokenAuthorized(run, village.owner_id, token, village.token_hash))) {
        sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
        return
      }
      await run(
        `DELETE FROM trocas WHERE from_village = $1 OR to_village = $1`, [id],
      ).catch(() => undefined)
      await run(
        `DELETE FROM push_subscriptions WHERE village_id = $1`, [id],
      ).catch(() => undefined)
      await run(
        `DELETE FROM push_log WHERE village_id = $1`, [id],
      ).catch(() => undefined)
      await run(`DELETE FROM aldeias WHERE id = $1`, [id])
      sendJson(res, 200, { ok: true, configured: true, deleted: id })
      return
    }
    sendJson(res, 405, { ok: false, configured: true, error: 'method_not_allowed' })
  } catch {
    // Sem detalhes internos (nem a connection string) para o cliente.
    sendJson(res, 502, { ok: false, configured: true, error: 'db_unavailable' })
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAldeias(req, res)
}
