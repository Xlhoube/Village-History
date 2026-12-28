// Aldeia Viva — /api/conta (login simples, substitui códigos de ligação)
//
// POST { action:'registar', email, password, userId?, token? }
//   -> cria a conta. Se vier a identidade anónima atual (userId+token
//      válidos), a conta fica ligada a esse utilizador e à aldeia dele
//      (migração sem perder nada). Devolve sessão + código de
//      recuperação (mostrado uma única vez; só o hash fica guardado).
// POST { action:'entrar', email, password }
//   -> sessão nova neste aparelho + aldeia da conta (a mais recente).
// POST { action:'recuperar', email, recoveryCode, password }
//   -> define nova palavra-passe com o código de recuperação, roda o
//      código, fecha as outras sessões e abre sessão neste aparelho.
// POST { action:'sair', token } -> fecha a sessão deste aparelho.
// POST { action:'estado', token } -> { email } se a sessão for válida.
//
// Segurança: origem verificada, rate limit apertado por IP+email,
// scrypt com salt, erro genérico no login (não revela se o email
// existe), palavra-passe/código nunca devolvidos nem registados.
// Sem DATABASE_URL: configured:false e a app continua local/anónima.

import {
  clientIp, getBrainConfig, isRequestAllowed, RateLimiter, readJsonBody,
  sendJson, type ApiRequest, type ApiResponse,
} from './_brain.js'
import {
  ensureSchema, hashToken, isDbConfigured, isValidId, isValidToken,
  neonRunner, type SqlRunner,
} from './_db.js'
import {
  buildClearSessionCookie, buildSessionCookie, burnPasswordTime, createSession,
  hashPassword, isValidPassword, normalizeEmail, normalizeRecoveryCode,
  randomRecoveryCode, randomUserId, readSessionCookie, recoveryCodeMatches,
  tokenAuthorized, verifyPassword,
} from './_auth.js'

const rateLimiter = new RateLimiter()
const AUTH_LIMIT_PER_MIN = 10

const VALID_LANGS = new Set(['pt', 'en', 'es', 'fr'])

function normalizeLang(value: unknown): string | null {
  return typeof value === 'string' && VALID_LANGS.has(value) ? value : null
}

interface AccountRow {
  id: string
  token_hash: string
  email: string | null
  password_hash: string | null
  recovery_hash: string | null
  lang: string | null
}

function asAccount(row: Record<string, unknown> | undefined): AccountRow | null {
  if (!row || typeof row.id !== 'string' || typeof row.token_hash !== 'string') return null
  return {
    id: row.id,
    token_hash: row.token_hash,
    email: typeof row.email === 'string' ? row.email : null,
    password_hash: typeof row.password_hash === 'string' ? row.password_hash : null,
    recovery_hash: typeof row.recovery_hash === 'string' ? row.recovery_hash : null,
    lang: normalizeLang(row.lang),
  }
}

async function accountByEmail(run: SqlRunner, email: string): Promise<AccountRow | null> {
  const { rows } = await run(
    `SELECT id, token_hash, email, password_hash, recovery_hash, lang
       FROM utilizadores WHERE lower(email) = $1`, [email],
  )
  return asAccount(rows[0])
}

async function latestVillageId(run: SqlRunner, userId: string): Promise<string | null> {
  const { rows } = await run(
    `SELECT id FROM aldeias WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 1`,
    [userId],
  )
  return typeof rows[0]?.id === 'string' ? rows[0].id : null
}

async function sessionReply(
  run: SqlRunner, res: ApiResponse, account: AccountRow,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const token = await createSession(run, account.id)
  res.setHeader?.('Set-Cookie', buildSessionCookie(token))
  await run(`UPDATE utilizadores SET last_seen_at = now() WHERE id = $1`, [account.id])
    .catch(() => undefined)
  sendJson(res, 200, {
    ok: true, configured: true,
    userId: account.id, token, email: account.email,
    lang: account.lang,
    villageId: await latestVillageId(run, account.id),
    ...extra,
  })
}

async function claimAnonymousVillage(
  run: SqlRunner, account: AccountRow, claimUserId: unknown, claimToken: unknown,
): Promise<void> {
  if (!isValidId(claimUserId) || !isValidToken(claimToken) ||
      claimUserId === account.id || await latestVillageId(run, account.id)) return
  const { rows } = await run(
    `SELECT id, token_hash, email, password_hash, recovery_hash, lang
       FROM utilizadores WHERE id = $1`, [claimUserId],
  )
  const claim = asAccount(rows[0])
  if (!claim || claim.email ||
      !await tokenAuthorized(run, claim.id, claimToken, claim.token_hash)) return
  await run(`UPDATE aldeias SET owner_id = $2 WHERE owner_id = $1`,
    [claim.id, account.id]).catch(() => undefined)
  await run(`UPDATE push_subscriptions SET user_id = $2 WHERE user_id = $1`,
    [claim.id, account.id]).catch(() => undefined)
}

async function handleRegister(
  run: SqlRunner, res: ApiResponse, body: Record<string, unknown>,
): Promise<void> {
  const email = normalizeEmail(body.email)
  if (!email || !isValidPassword(body.password)) {
    sendJson(res, 400, { ok: false, configured: true, error: 'invalid_credentials' })
    return
  }
  const existing = await accountByEmail(run, email)
  if (existing) {
    // Registo idempotente: se a primeira resposta se perdeu (rede/PWA)
    // e a pessoa tenta outra vez com a mesma palavra-passe, isto é um
    // login válido — não um erro seco «email já tem conta».
    if (existing.password_hash &&
        await verifyPassword(body.password, existing.password_hash)) {
      await claimAnonymousVillage(run, existing, body.userId, body.token)
      await sessionReply(run, res, existing, { alreadyRegistered: true })
      return
    }
    sendJson(res, 409, { ok: false, configured: true, error: 'email_in_use' })
    return
  }

  // Migração: identidade anónima atual válida -> a conta nasce nela,
  // e a aldeia que já lá está passa a ser a aldeia da conta.
  let account: AccountRow | null = null
  if (isValidId(body.userId) && isValidToken(body.token)) {
    const { rows } = await run(
      `SELECT id, token_hash, email, password_hash, recovery_hash, lang
         FROM utilizadores WHERE id = $1`, [body.userId],
    )
    const current = asAccount(rows[0])
    if (current && !current.email &&
        await tokenAuthorized(run, current.id, body.token, current.token_hash)) {
      account = current
    }
  }
  if (!account) {
    // Conta nova sem aldeia ainda. O token_hash é de um segredo que
    // ninguém conhece: só as sessões de login autorizam este utilizador.
    const id = randomUserId()
    const secretHash = hashToken(randomUserId() + randomUserId())
    await run(
      `INSERT INTO utilizadores (id, token_hash) VALUES ($1, $2)`, [id, secretHash],
    )
    account = { id, token_hash: secretHash, email: null, password_hash: null, recovery_hash: null, lang: null }
  }

  const recoveryCode = randomRecoveryCode()
  const passwordHash = await hashPassword(body.password)
  const reqLang = normalizeLang(body.lang)
  try {
    await run(
      `UPDATE utilizadores SET email = $2, password_hash = $3, recovery_hash = $4, lang = COALESCE($5, lang)
        WHERE id = $1`,
      [account.id, email, passwordHash, hashToken(recoveryCode), reqLang],
    )
  } catch {
    // Corrida com outro registo do mesmo email (índice único).
    sendJson(res, 409, { ok: false, configured: true, error: 'email_in_use' })
    return
  }
  account.email = email
  if (reqLang) account.lang = reqLang
  await sessionReply(run, res, account, { recoveryCode })
}

async function handleLogin(
  run: SqlRunner, res: ApiResponse, body: Record<string, unknown>,
): Promise<void> {
  const email = normalizeEmail(body.email)
  if (!email || typeof body.password !== 'string' || !body.password) {
    sendJson(res, 401, { ok: false, configured: true, error: 'bad_credentials' })
    return
  }
  const account = await accountByEmail(run, email)
  const ok = account?.password_hash
    ? await verifyPassword(body.password, account.password_hash)
    : await burnPasswordTime(body.password)
  if (!account || !ok) {
    sendJson(res, 401, { ok: false, configured: true, error: 'bad_credentials' })
    return
  }
  // Conta ainda sem aldeia + aldeia anónima deste aparelho: adota-a,
  // para o login não deixar a aldeia local órfã do dono antigo.
  await claimAnonymousVillage(run, account, body.claimUserId, body.claimToken)
  await sessionReply(run, res, account)
}

async function handleRecover(
  run: SqlRunner, res: ApiResponse, body: Record<string, unknown>,
): Promise<void> {
  const email = normalizeEmail(body.email)
  const code = normalizeRecoveryCode(body.recoveryCode)
  if (!email || !code || !isValidPassword(body.password)) {
    sendJson(res, 400, { ok: false, configured: true, error: 'invalid_recovery' })
    return
  }
  const account = await accountByEmail(run, email)
  if (!account?.recovery_hash || !recoveryCodeMatches(code, account.recovery_hash)) {
    sendJson(res, 401, { ok: false, configured: true, error: 'bad_recovery' })
    return
  }
  const recoveryCode = randomRecoveryCode()
  await run(
    `UPDATE utilizadores SET password_hash = $2, recovery_hash = $3 WHERE id = $1`,
    [account.id, await hashPassword(body.password), hashToken(recoveryCode)],
  )
  // Quem recuperou a conta fecha as sessões antigas todas.
  await run(`DELETE FROM sessoes WHERE user_id = $1`, [account.id])
    .catch(() => undefined)
  await sessionReply(run, res, account, { recoveryCode })
}

export async function handleConta(
  req: ApiRequest, res: ApiResponse, runOverride?: SqlRunner | null,
): Promise<void> {
  const config = getBrainConfig()
  if (!isRequestAllowed(req, config)) {
    sendJson(res, 403, { ok: false, error: 'forbidden_origin' })
    return
  }
  const run = runOverride !== undefined ? runOverride : neonRunner()
  if (!run || (runOverride === undefined && !isDbConfigured())) {
    sendJson(res, 200, { ok: false, configured: false, error: 'db_not_configured' })
    return
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, configured: true, error: 'method_not_allowed' })
    return
  }
  const body = readJsonBody(req, 8192)
  if (!body || typeof body.action !== 'string') {
    sendJson(res, 400, { ok: false, configured: true, error: 'invalid_request' })
    return
  }
  // Rate limit por IP e por email (trava força bruta sem bloquear a aldeia).
  const emailKey = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!rateLimiter.allow(`${clientIp(req)}:conta`, AUTH_LIMIT_PER_MIN) ||
      (emailKey && !rateLimiter.allow(`conta:${emailKey}`, AUTH_LIMIT_PER_MIN))) {
    sendJson(res, 429, { ok: false, configured: true, error: 'rate_limited' })
    return
  }

  try {
    await ensureSchema(run)
    switch (body.action) {
      case 'registar': await handleRegister(run, res, body); return
      case 'entrar': await handleLogin(run, res, body); return
      case 'recuperar': await handleRecover(run, res, body); return
      case 'sair': {
        const cookieToken = readSessionCookie(req.headers?.cookie)
        const tokenToClose = isValidToken(body.token) ? body.token : (isValidToken(cookieToken) ? cookieToken : null)
        if (tokenToClose) {
          await run(`DELETE FROM sessoes WHERE token_hash = $1`, [hashToken(tokenToClose)])
            .catch(() => undefined)
        }
        res.setHeader?.('Set-Cookie', buildClearSessionCookie())
        sendJson(res, 200, { ok: true, configured: true })
        return
      }
      case 'estado': {
        const cookieToken = readSessionCookie(req.headers?.cookie)
        const activeToken = isValidToken(body.token) ? body.token : (isValidToken(cookieToken) ? cookieToken : null)
        if (!activeToken) {
          sendJson(res, 200, { ok: true, configured: true, email: null, lang: null })
          return
        }
        const { rows } = await run(
          `SELECT u.email, u.lang FROM sessoes s JOIN utilizadores u ON u.id = s.user_id
            WHERE s.token_hash = $1 AND s.expires_at > now()`,
          [hashToken(activeToken)],
        )
        sendJson(res, 200, {
          ok: true, configured: true,
          email: typeof rows[0]?.email === 'string' ? rows[0].email : null,
          lang: normalizeLang(rows[0]?.lang),
        })
        return
      }
      case 'idioma': {
        const lang = normalizeLang(body.lang)
        if (!lang || !isValidToken(body.token)) {
          sendJson(res, 400, { ok: false, configured: true, error: 'invalid_request' })
          return
        }
        const { rows } = await run(
          `SELECT s.user_id FROM sessoes s WHERE s.token_hash = $1 AND s.expires_at > now()`,
          [hashToken(body.token)],
        )
        const uid = typeof rows[0]?.user_id === 'string' ? rows[0].user_id : null
        if (!uid) {
          sendJson(res, 403, { ok: false, configured: true, error: 'bad_token' })
          return
        }
        await run(`UPDATE utilizadores SET lang = $2 WHERE id = $1`, [uid, lang])
        sendJson(res, 200, { ok: true, configured: true, lang })
        return
      }
      default:
        sendJson(res, 400, { ok: false, configured: true, error: 'invalid_action' })
    }
  } catch {
    sendJson(res, 502, { ok: false, configured: true, error: 'db_unavailable' })
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleConta(req, res)
}
