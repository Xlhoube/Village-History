// Aldeia Viva — conta simples (email + palavra-passe) sobre a Neon.
//
// A palavra-passe nunca é guardada nem devolvida: só o hash scrypt
// (salt aleatório por conta). Cada aparelho com sessão tem um token
// próprio (só o hash fica na BD, tabela sessoes, validade 180 dias);
// sair num aparelho não deita os outros abaixo. O token anónimo antigo
// e o código de ligação continuam a valer como fallback.
//
// Sem serviço de email configurado não há magic link nem recuperação
// por email: ao criar conta geramos um código de recuperação mostrado
// uma única vez (guardado só em hash), que permite definir nova
// palavra-passe. Se um dia houver RESEND_API_KEY, pode somar-se o email.

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { hashToken, tokenMatches, type SqlRunner } from './_db.js'

export const SESSION_DAYS = 180
export const SESSION_COOKIE_NAME = 'av_session'

export function buildSessionCookie(
  token: string,
  maxAgeDays = SESSION_DAYS,
  secure = process.env.NODE_ENV === 'production',
): string {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeDays * 86400}${secure ? '; Secure' : ''}`
}

export function buildClearSessionCookie(
  secure = process.env.NODE_ENV === 'production',
): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`
}

export function readSessionCookie(
  cookieHeader: string | string[] | undefined,
): string | null {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader
  if (!raw) return null
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const name = part.slice(0, idx).trim()
    if (name !== SESSION_COOKIE_NAME) continue
    try {
      const value = decodeURIComponent(part.slice(idx + 1).trim())
      return value || null
    } catch {
      return null
    }
  }
  return null
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  if (email.length < 5 || email.length > 254) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null
  return email
}

export function isValidPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 200
}

// --- Hash da palavra-passe (scrypt) ----------------------------------------

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const KEY_LEN = 64

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => (err ? reject(err) : resolve(key)))
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt)
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P,
    salt.toString('base64'), key.toString('base64')].join('$')
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  try {
    const salt = Buffer.from(parts[4], 'base64')
    const expected = Buffer.from(parts[5], 'base64')
    if (salt.length === 0 || expected.length !== KEY_LEN) return false
    const key = await scryptAsync(password, salt)
    return timingSafeEqual(key, expected)
  } catch {
    return false
  }
}

/** Hash válido de uma palavra-passe impossível: iguala o tempo de
 *  resposta quando o email não existe (não revela contas). */
let dummyHash: Promise<string> | null = null
export function burnPasswordTime(password: string): Promise<boolean> {
  dummyHash ??= hashPassword(randomBytes(24).toString('base64'))
  return dummyHash.then((h) => verifyPassword(password, h))
}

// --- Tokens de sessão / recuperação ----------------------------------------

/** Token opaco no formato que isValidToken aceita (24–128, [a-zA-Z0-9_-]). */
export function randomSessionToken(): string {
  return `sessao_${randomBytes(27).toString('base64url')}`
}

export function randomUserId(): string {
  return `utilizador_${randomBytes(18).toString('base64url')}`
}

/** Código de recuperação legível, ex.: «aldeia-4f8k-2m9x-7p3q». */
export function randomRecoveryCode(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const bytes = randomBytes(12)
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
  return `aldeia-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`
}

export function normalizeRecoveryCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const code = value.trim().toLowerCase().replace(/\s+/g, '')
  return /^aldeia-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/.test(code) ? code : null
}

export function recoveryCodeMatches(code: string, storedHash: string): boolean {
  return tokenMatches(code, storedHash)
}

export async function createSession(run: SqlRunner, userId: string): Promise<string> {
  const token = randomSessionToken()
  await run(
    `INSERT INTO sessoes (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
    [hashToken(token), userId, String(SESSION_DAYS)],
  )
  // Limpeza oportunista das sessões expiradas deste utilizador.
  await run(
    `DELETE FROM sessoes WHERE user_id = $1 AND expires_at <= now()`, [userId],
  ).catch(() => undefined)
  return token
}

/**
 * O token autoriza agir como este utilizador? Vale o token anónimo
 * original (código de ligação) ou uma sessão de login válida.
 * A consulta extra só acontece quando o token não é o original.
 */
export async function tokenAuthorized(
  run: SqlRunner, userId: string, token: string, ownerTokenHash: string,
): Promise<boolean> {
  if (tokenMatches(token, ownerTokenHash)) return true
  const { rows } = await run(
    `SELECT 1 AS ok FROM sessoes
      WHERE token_hash = $1 AND user_id = $2 AND expires_at > now()`,
    [hashToken(token), userId],
  ).catch(() => ({ rows: [] as Record<string, unknown>[] }))
  return rows.length > 0
}
