// Aldeia Viva — /api/simulacao (simulação no servidor, opt-in)
//
// GET  /api/simulacao  -> uma corrida do agendamento (vercel.json
//      "schedules", de hora em hora): avança as aldeias com opt-in
//      pelo tempo real devido e manda push dos eventos especiais.
//      Se CRON_SECRET estiver nas env vars, exige
//      Authorization: Bearer <CRON_SECRET> (a Vercel envia-o nos
//      disparos agendados). Sem segredo, o disparo é inofensivo por
//      desenho: só avança tempo devido de aldeias com opt-in, com
//      lock, tetos e rate limit — disparar cedo/repetido não inventa
//      tempo nem toca em aldeias sem opt-in.
// POST /api/simulacao { action: 'estado'|'ativar'|'desativar',
//      villageId, token } -> opt-in da própria aldeia (token do dono).
//
// Sem DATABASE_URL: configured:false e tudo continua local (o
// catch-up do aparelho ao reabrir cobre a ausência, como antes).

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
  ensureSchema,
  isDbConfigured,
  isValidId,
  isValidToken,
  neonRunner,
  type SqlRunner,
} from './_db.js'
import { runServerSimulation } from './_simulacao.js'
import { tokenAuthorized } from './_auth.js'

const rateLimiter = new RateLimiter()
const RUN_LIMIT_PER_MIN = 6
const POST_LIMIT_PER_MIN = 30

function cronSecretOk(req: ApiRequest): boolean {
  const secret = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.CRON_SECRET?.trim()
  if (!secret) return true
  const auth = headerValue(req, 'authorization') ?? ''
  return auth === `Bearer ${secret}`
}

async function handleRun(run: SqlRunner, req: ApiRequest, res: ApiResponse): Promise<void> {
  if (!cronSecretOk(req)) {
    sendJson(res, 401, { ok: false, configured: true, error: 'bad_cron_secret' })
    return
  }
  if (!rateLimiter.allow(`${clientIp(req)}:sim-run`, RUN_LIMIT_PER_MIN)) {
    sendJson(res, 429, { ok: false, configured: true, error: 'rate_limited' })
    return
  }
  const result = await runServerSimulation(run)
  // Só contagens: ids/estados das aldeias não saem daqui.
  sendJson(res, 200, {
    ok: true, configured: true,
    examined: result.examined,
    advanced: result.advanced,
    ticksRun: result.ticksRun,
    pushSent: result.pushSent,
  })
}

async function handleOptIn(run: SqlRunner, req: ApiRequest, res: ApiResponse): Promise<void> {
  const body = readJsonBody(req, 65_536)
  const action = body?.action
  const villageId = body?.villageId
  const token = body?.token
  if (
    !body ||
    (action !== 'estado' && action !== 'ativar' && action !== 'desativar') ||
    !isValidId(villageId) || !isValidToken(token)
  ) {
    sendJson(res, 400, { ok: false, configured: true, error: 'invalid_request' })
    return
  }
  const village = (await run(
    `SELECT a.id, a.owner_id, a.server_sim_enabled, a.last_server_sim_at,
            (a.state->>'lastRealTimestampMs') AS anchor, u.token_hash
       FROM aldeias a JOIN utilizadores u ON u.id = a.owner_id
      WHERE a.id = $1`,
    [villageId],
  )).rows[0]
  if (!village) {
    sendJson(res, 404, { ok: false, configured: true, error: 'not_found' })
    return
  }
  if (typeof village.token_hash !== 'string' ||
      !(await tokenAuthorized(run, String(village.owner_id ?? ''), token, village.token_hash))) {
    sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
    return
  }

  let enabled = village.server_sim_enabled === true
  if (action !== 'estado') {
    enabled = action === 'ativar'
    const anchor = Number(village.anchor)
    await run(
      `UPDATE aldeias SET server_sim_enabled = $2,
              last_real_ts = COALESCE(last_real_ts, $3)
        WHERE id = $1`,
      [villageId, enabled, Number.isFinite(anchor) && anchor > 0 ? Math.floor(anchor) : null],
    )
  }
  sendJson(res, 200, {
    ok: true, configured: true, enabled,
    lastServerSimAt: typeof village.last_server_sim_at === 'string'
      ? village.last_server_sim_at
      : null,
  })
}

export async function handleSimulacao(
  req: ApiRequest, res: ApiResponse, runOverride?: SqlRunner | null,
): Promise<void> {
  const run = runOverride !== undefined ? runOverride : neonRunner()
  if (!run || (runOverride === undefined && !isDbConfigured())) {
    sendJson(res, 200, { ok: false, configured: false, error: 'db_not_configured' })
    return
  }
  try {
    await ensureSchema(run)
    if (req.method === 'GET') {
      await handleRun(run, req, res)
      return
    }
    if (req.method === 'POST') {
      // Opt-in é ação do dono a partir da app: mesma origem dos outros POST.
      if (!isRequestAllowed(req, getBrainConfig())) {
        sendJson(res, 403, { ok: false, error: 'forbidden_origin' })
        return
      }
      if (!rateLimiter.allow(`${clientIp(req)}:sim-post`, POST_LIMIT_PER_MIN)) {
        sendJson(res, 429, { ok: false, configured: true, error: 'rate_limited' })
        return
      }
      await handleOptIn(run, req, res)
      return
    }
    sendJson(res, 405, { ok: false, configured: true, error: 'method_not_allowed' })
  } catch {
    sendJson(res, 502, { ok: false, configured: true, error: 'db_unavailable' })
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleSimulacao(req, res)
}
