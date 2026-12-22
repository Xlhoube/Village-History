// Aldeia Viva — /api/simulacao (simulação no servidor, sempre ativa)
//
// GET  /api/simulacao  -> uma corrida do agendamento (vercel.json
//      "schedules", de hora em hora): avança todas as aldeias da
//      nuvem pelo tempo real devido e manda push dos eventos especiais.
//      Se CRON_SECRET estiver nas env vars, exige
//      Authorization: Bearer <CRON_SECRET> (a Vercel envia-o nos
//      disparos agendados). Sem segredo, o disparo é inofensivo por
//      desenho: só avança tempo devido, com lock, tetos e rate
//      limit — disparar cedo/repetido não inventa tempo.
// POST /api/simulacao { action: 'estado'|'ativar'|'desativar',
//      villageId, token } -> estado da própria aldeia (token do
//      dono). Não há interruptor: 'desativar' de versões antigas da
//      app é aceite mas ignorado — a aldeia está sempre viva.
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

async function handleStatus(run: SqlRunner, req: ApiRequest, res: ApiResponse): Promise<void> {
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

  // Sempre ativa: qualquer ação (incl. 'desativar' de apps antigas)
  // confirma o estado e repõe a âncora legada, sem desligar nada.
  const anchor = Number(village.anchor)
  await run(
    `UPDATE aldeias SET server_sim_enabled = true,
            last_real_ts = COALESCE(last_real_ts, $2)
      WHERE id = $1`,
    [villageId, Number.isFinite(anchor) && anchor > 0 ? Math.floor(anchor) : null],
  )
  const enabled = true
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
      // Estado é ação do dono a partir da app: mesma origem dos outros POST.
      if (!isRequestAllowed(req, getBrainConfig())) {
        sendJson(res, 403, { ok: false, error: 'forbidden_origin' })
        return
      }
      if (!rateLimiter.allow(`${clientIp(req)}:sim-post`, POST_LIMIT_PER_MIN)) {
        sendJson(res, 429, { ok: false, configured: true, error: 'rate_limited' })
        return
      }
      await handleStatus(run, req, res)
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
