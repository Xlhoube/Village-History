// Aldeia Viva — /api/push (Web Push VAPID, subscrições na Neon)
//
// GET  /api/push -> { configured, publicKey }  (chave pública VAPID;
//      sem DATABASE_URL: configured:false e ficam as notificações locais)
// POST /api/push { action:'subscribe', villageId, token, subscription, prefs }
// POST /api/push { action:'unsubscribe', villageId, token, endpoint }
// POST /api/push { action:'prefs', villageId, token, endpoint, prefs }
// POST /api/push { action:'teste', villageId, token }
//      -> push de teste às subscrições da própria aldeia
//
// Segurança: origem verificada, rate limit, token do dono exigido para
// mexer nas subscrições da aldeia, endpoint só de serviços push
// conhecidos (anti-SSRF), chave privada VAPID nunca devolvida.

import {
  clientIp, getBrainConfig, isRequestAllowed, RateLimiter, readJsonBody,
  sendJson, type ApiRequest, type ApiResponse,
} from './_brain.js'
import {
  ensureSchema, isDbConfigured, isValidId, isValidToken, neonRunner,
  type SqlRunner,
} from './_db.js'
import {
  endpointHash, ensureVapidKeys, parsePushPrefs, parsePushSubscription,
  sendPushToVillage, type PushSender,
} from './_push.js'
import { tokenAuthorized } from './_auth.js'

const rateLimiter = new RateLimiter()
const READ_LIMIT_PER_MIN = 60
const WRITE_LIMIT_PER_MIN = 30

async function villageAuth(
  run: SqlRunner, villageId: string, token: string,
): Promise<{ name: string; ownerId: string } | null> {
  const row = (await run(
    `SELECT a.name, a.owner_id, u.token_hash
       FROM aldeias a JOIN utilizadores u ON u.id = a.owner_id
      WHERE a.id = $1`,
    [villageId],
  )).rows[0]
  if (!row || typeof row.token_hash !== 'string') return null
  if (!(await tokenAuthorized(run, String(row.owner_id ?? ''), token, row.token_hash))) return null
  return { name: String(row.name ?? ''), ownerId: String(row.owner_id ?? '') }
}

export async function handlePush(
  req: ApiRequest,
  res: ApiResponse,
  runOverride?: SqlRunner | null,
  deps: { sender?: PushSender } = {},
): Promise<void> {
  const config = getBrainConfig()
  if (!isRequestAllowed(req, config)) {
    sendJson(res, 403, { ok: false, error: 'forbidden_origin' })
    return
  }
  const run = runOverride !== undefined ? runOverride : neonRunner()
  if (!run || (runOverride === undefined && !isDbConfigured())) {
    // Fallback local: sem Neon não há push de servidor.
    if (req.method === 'GET') {
      sendJson(res, 200, { ok: true, configured: false, publicKey: null })
    } else {
      sendJson(res, 200, { ok: false, configured: false, error: 'db_not_configured' })
    }
    return
  }

  const isWrite = req.method === 'POST'
  if (!rateLimiter.allow(
    `${clientIp(req)}:push:${isWrite ? 'w' : 'r'}`,
    isWrite ? WRITE_LIMIT_PER_MIN : READ_LIMIT_PER_MIN,
  )) {
    sendJson(res, 429, { ok: false, configured: true, error: 'rate_limited' })
    return
  }

  try {
    await ensureSchema(run)
    if (req.method === 'GET') {
      const vapid = await ensureVapidKeys(run)
      sendJson(res, 200, { ok: true, configured: true, publicKey: vapid.publicKey })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, configured: true, error: 'method_not_allowed' })
      return
    }

    const body = readJsonBody(req, 16_384)
    if (!body) {
      sendJson(res, 413, { ok: false, configured: true, error: 'body_too_large_or_invalid' })
      return
    }
    const { action, villageId, token } = body
    if (!isValidId(villageId) || !isValidToken(token) ||
        !['subscribe', 'unsubscribe', 'prefs', 'teste'].includes(action as string)) {
      sendJson(res, 400, { ok: false, configured: true, error: 'invalid_push_request' })
      return
    }
    const auth = await villageAuth(run, villageId, token)
    if (!auth) {
      // Aldeia ainda não sincronizada ou token errado: o cliente
      // sincroniza primeiro e tenta outra vez.
      sendJson(res, 403, { ok: false, configured: true, error: 'bad_token_or_unknown_village' })
      return
    }

    if (action === 'subscribe') {
      const subscription = parsePushSubscription(body.subscription)
      if (!subscription) {
        sendJson(res, 400, { ok: false, configured: true, error: 'invalid_subscription' })
        return
      }
      const prefs = parsePushPrefs(body.prefs)
      await run(
        `INSERT INTO push_subscriptions
           (endpoint_hash, village_id, user_id, endpoint, p256dh, auth, prefs, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,now())
         ON CONFLICT (endpoint_hash) DO UPDATE SET
           village_id = EXCLUDED.village_id, user_id = EXCLUDED.user_id,
           endpoint = EXCLUDED.endpoint, p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth, prefs = EXCLUDED.prefs, updated_at = now()`,
        [
          endpointHash(subscription.endpoint), villageId, auth.ownerId,
          subscription.endpoint, subscription.p256dh, subscription.auth,
          JSON.stringify(prefs),
        ],
      )
      const vapid = await ensureVapidKeys(run)
      sendJson(res, 200, { ok: true, configured: true, publicKey: vapid.publicKey })
      return
    }

    if (action === 'unsubscribe' || action === 'prefs') {
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : ''
      if (endpoint.length < 20 || endpoint.length > 1024) {
        sendJson(res, 400, { ok: false, configured: true, error: 'invalid_endpoint' })
        return
      }
      if (action === 'unsubscribe') {
        await run(
          `DELETE FROM push_subscriptions WHERE endpoint_hash = $1 AND village_id = $2`,
          [endpointHash(endpoint), villageId],
        )
      } else {
        await run(
          `UPDATE push_subscriptions SET prefs = $3::jsonb, updated_at = now()
            WHERE endpoint_hash = $1 AND village_id = $2`,
          [endpointHash(endpoint), villageId, JSON.stringify(parsePushPrefs(body.prefs))],
        )
      }
      sendJson(res, 200, { ok: true, configured: true })
      return
    }

    // teste: confirma no telemóvel (mesmo com a app fechada a seguir).
    const result = await sendPushToVillage(run, villageId, [{
      title: '🔔 Aldeia Viva — teste',
      body: `As notificações de ${auth.name || 'a tua aldeia'} chegam mesmo com a app fechada.`,
      tag: 'aldeia-viva-teste',
      url: '/#diario',
      type: null,
      dedupeKey: `teste:${Date.now()}`,
    }], deps)
    sendJson(res, 200, { ok: true, configured: true, ...result })
  } catch {
    sendJson(res, 502, { ok: false, configured: true, error: 'db_unavailable' })
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handlePush(req, res)
}
