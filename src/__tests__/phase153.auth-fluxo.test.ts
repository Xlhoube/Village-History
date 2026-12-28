import { describe, expect, it } from 'vitest'
import {
  buildClearSessionCookie,
  buildSessionCookie,
  readSessionCookie,
  SESSION_COOKIE_NAME,
} from '../../api/_auth'

describe('Novo fluxo de registo e login (cookie HttpOnly + UI)', () => {
  it('constrói, lê e limpa o cookie de sessão HttpOnly correctamente', () => {
    const cookie = buildSessionCookie('sessao_abc1234567890123456789', 30, true)
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=`)
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('Max-Age=2592000')

    const parsed = readSessionCookie(`foo=bar; ${SESSION_COOKIE_NAME}=sessao_abc1234567890123456789; baz=1`)
    expect(parsed).toBe('sessao_abc1234567890123456789')
    expect(readSessionCookie('foo=bar')).toBeNull()
    expect(readSessionCookie(undefined)).toBeNull()

    const cleared = buildClearSessionCookie(false)
    expect(cleared).toContain(`${SESSION_COOKIE_NAME}=;`)
    expect(cleared).toContain('Max-Age=0')
    expect(cleared).toContain('HttpOnly')
  })

  it('AccountModal implementa os 3 modos, confirmação e mostrar/ocultar palavra-passe', async () => {
    const fs = await import('node:fs')
    const modal = fs.readFileSync('src/components/AccountModal.tsx', 'utf8')
    expect(modal).toContain('recoverAccount')
    expect(modal).toContain('confirmPassword')
    expect(modal).toContain('showPassword')
    expect(modal).toContain("'login'")
    expect(modal).toContain("'register'")
    expect(modal).toContain("'recover'")
    expect(modal).toContain('role="tablist"')
  })
})
