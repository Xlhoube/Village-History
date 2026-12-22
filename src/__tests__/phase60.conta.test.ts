// Conta simples (email + palavra-passe): hash scrypt, registo com
// migração da identidade anónima, login, recuperação, sessão a
// autorizar a aldeia e código de ligação antigo como fallback.
import { describe, expect, it, beforeEach } from 'vitest'
import {
  hashToken, __resetSchemaForTests, type SqlRunner,
} from '../../api/_db'
import {
  hashPassword, normalizeEmail, normalizeRecoveryCode, verifyPassword,
} from '../../api/_auth'
import { handleConta } from '../../api/conta'
import { handleAldeias } from '../../api/aldeias'
import type { ApiRequest, ApiResponse } from '../../api/_brain'
import { createInitialWorld } from '../engine/simulation'
import { cloudStateCopy } from '../engine/cloud'

const ANON_TOKEN = 'segredo_abcdefghijklmnopqrstuvwx'

function fakeRes() {
  const out: { status: number; body: any } = { status: 0, body: null }
  const res: ApiResponse = {
    status(code) { out.status = code; return res },
    json(body) { out.body = body },
    setHeader() { /* noop */ },
  }
  return { res, out }
}

function req(partial: Partial<ApiRequest> & { url?: string }): ApiRequest {
  return {
    method: 'POST',
    headers: { origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app' },
    ...partial,
  } as ApiRequest
}

interface UserRow {
  id: string; token_hash: string; email: string | null
  password_hash: string | null; recovery_hash: string | null
}

/** SQL simulado: utilizadores + sessoes + aldeias (mínimo p/ conta). */
function fakeDb() {
  const users = new Map<string, UserRow>()
  const sessions = new Map<string, { user_id: string }>()
  const villages = new Map<string, Record<string, any>>()
  const run: SqlRunner = async (query, params = []) => {
    const q = query.replace(/\s+/g, ' ')
    if (q.startsWith('CREATE') || q.startsWith('ALTER')) return { rows: [] }
    if (q.includes('FROM utilizadores WHERE lower(email)')) {
      const u = [...users.values()].find((x) => x.email === params[0])
      return { rows: u ? [{ ...u }] : [] }
    }
    if (q.includes('FROM utilizadores WHERE id = $1')) {
      const u = users.get(String(params[0]))
      return { rows: u ? [{ ...u }] : [] }
    }
    if (q.startsWith('INSERT INTO utilizadores')) {
      users.set(String(params[0]), {
        id: String(params[0]), token_hash: String(params[1]),
        email: null, password_hash: null, recovery_hash: null,
      })
      return { rows: [] }
    }
    if (q.startsWith('UPDATE utilizadores SET email')) {
      const u = users.get(String(params[0]))!
      if ([...users.values()].some((x) => x.email === params[1] && x.id !== u.id)) {
        throw new Error('unique_violation')
      }
      u.email = String(params[1]); u.password_hash = String(params[2])
      u.recovery_hash = String(params[3])
      return { rows: [] }
    }
    if (q.startsWith('UPDATE utilizadores SET password_hash')) {
      const u = users.get(String(params[0]))!
      u.password_hash = String(params[1]); u.recovery_hash = String(params[2])
      return { rows: [] }
    }
    if (q.startsWith('UPDATE utilizadores SET last_seen_at')) return { rows: [] }
    if (q.startsWith('INSERT INTO sessoes')) {
      sessions.set(String(params[0]), { user_id: String(params[1]) })
      return { rows: [] }
    }
    if (q.startsWith('DELETE FROM sessoes WHERE user_id') && q.includes('expires_at')) {
      return { rows: [] } // limpeza de expiradas: nenhuma no simulado
    }
    if (q.startsWith('DELETE FROM sessoes WHERE user_id')) {
      for (const [k, v] of sessions) if (v.user_id === params[0]) sessions.delete(k)
      return { rows: [] }
    }
    if (q.startsWith('DELETE FROM sessoes WHERE token_hash')) {
      sessions.delete(String(params[0]))
      return { rows: [] }
    }
    if (q.includes('FROM sessoes') && q.includes('SELECT 1')) {
      const s = sessions.get(String(params[0]))
      return { rows: s && s.user_id === params[1] ? [{ ok: 1 }] : [] }
    }
    if (q.includes('SELECT u.email FROM sessoes')) {
      const s = sessions.get(String(params[0]))
      const u = s ? users.get(s.user_id) : undefined
      return { rows: u ? [{ email: u.email }] : [] }
    }
    if (q.startsWith('SELECT id FROM aldeias WHERE owner_id')) {
      const v = [...villages.values()].find((x) => x.owner_id === params[0])
      return { rows: v ? [{ id: v.id }] : [] }
    }
    if (q.startsWith('UPDATE aldeias SET owner_id')) {
      for (const v of villages.values()) {
        if (v.owner_id === params[0]) v.owner_id = params[1]
      }
      return { rows: [] }
    }
    if (q.startsWith('UPDATE push_subscriptions')) return { rows: [] }
    // aldeias.ts: guardar + ler completa
    if (q.includes('SELECT a.id, a.owner_id, a.revision, a.total_ticks, u.token_hash,')) {
      const v = villages.get(String(params[0]))
      if (!v) return { rows: [] }
      return { rows: [{ ...v, token_hash: users.get(v.owner_id)?.token_hash, diary_ids: [] }] }
    }
    if (q.includes('SELECT a.id, a.owner_id, a.revision, a.total_ticks, a.state')) {
      const v = villages.get(String(params[0]))
      if (!v) return { rows: [] }
      return { rows: [{ ...v, token_hash: users.get(v.owner_id)?.token_hash }] }
    }
    if (q.startsWith('SELECT id, token_hash FROM utilizadores')) {
      const u = users.get(String(params[0]))
      return { rows: u ? [{ id: u.id, token_hash: u.token_hash }] : [] }
    }
    if (q.startsWith('INSERT INTO aldeias')) {
      const [id, owner_id, name] = params
      const prev = villages.get(String(id))
      villages.set(String(id), {
        id, owner_id, name,
        revision: prev ? prev.revision + 1 : 1,
        total_ticks: params[11], state: JSON.parse(String(params[9])),
      })
      return { rows: [{ revision: villages.get(String(id))!.revision }] }
    }
    throw new Error(`SQL não simulado: ${q.slice(0, 90)}`)
  }
  return { run, users, sessions, villages }
}

let ipSeq = 0
async function conta(run: SqlRunner, body: Record<string, unknown>) {
  const { res, out } = fakeRes()
  // IP distinto por chamada: o rate limit real não deve interferir.
  await handleConta(req({
    body,
    headers: {
      origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app',
      'x-real-ip': `10.0.0.${++ipSeq}`,
    },
  }), res, run)
  return out
}

describe('phase60 conta simples', () => {
  beforeEach(() => __resetSchemaForTests())

  it('hash scrypt verifica e rejeita; email/código normalizam', async () => {
    const hash = await hashPassword('palavra-passe-segura')
    expect(hash).not.toContain('palavra-passe-segura')
    expect(await verifyPassword('palavra-passe-segura', hash)).toBe(true)
    expect(await verifyPassword('errada-errada', hash)).toBe(false)
    expect(normalizeEmail('  Silvio@Exemplo.PT ')).toBe('silvio@exemplo.pt')
    expect(normalizeEmail('não-é-email')).toBeNull()
    expect(normalizeRecoveryCode(' ALDEIA-AB12-CD34-EF56 ')).toBe('aldeia-ab12-cd34-ef56')
    expect(normalizeRecoveryCode('aldeia-xxxx')).toBeNull()
  })

  it('registo migra a identidade anónima e a aldeia; login noutro aparelho traz a aldeia', async () => {
    const db = fakeDb()
    // Aparelho 1 anónimo guarda a aldeia na nuvem (como hoje).
    const state = cloudStateCopy(createInitialWorld())
    const villageId = state.villageProfile!.id
    const save = fakeRes()
    await handleAldeias(req({
      body: { userId: 'utilizador_anon1', villageId, token: ANON_TOKEN, baseRevision: null, state },
    }), save.res, db.run)
    expect(save.out.status).toBe(200)

    const reg = await conta(db.run, {
      action: 'registar', email: 'silvio@exemplo.pt', password: 'palavra-passe-1',
      userId: 'utilizador_anon1', token: ANON_TOKEN,
    })
    expect(reg.status).toBe(200)
    expect(reg.body.userId).toBe('utilizador_anon1')
    expect(reg.body.villageId).toBe(villageId)
    expect(reg.body.recoveryCode).toMatch(/^aldeia-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/)
    // Palavra-passe nunca guardada em claro.
    expect(db.users.get('utilizador_anon1')!.password_hash).not.toContain('palavra-passe-1')

    // Aparelho 2: só email + palavra-passe, sem código nenhum.
    const login = await conta(db.run, {
      action: 'entrar', email: 'silvio@exemplo.pt', password: 'palavra-passe-1',
    })
    expect(login.status).toBe(200)
    expect(login.body.villageId).toBe(villageId)
    expect(login.body.token).not.toBe(ANON_TOKEN)

    // A sessão do aparelho 2 lê a aldeia completa…
    const full = fakeRes()
    await handleAldeias(req({
      method: 'GET', url: `/api/aldeias?id=${villageId}&full=1`,
      headers: {
        origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app',
        'x-village-token': login.body.token,
      },
    }), full.res, db.run)
    expect(full.out.status).toBe(200)
    expect(full.out.body.state.villageName).toBe(state.villageName)

    // …e o código de ligação antigo continua a valer (fallback).
    const legacy = fakeRes()
    await handleAldeias(req({
      method: 'GET', url: `/api/aldeias?id=${villageId}&full=1`,
      headers: {
        origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app',
        'x-village-token': ANON_TOKEN,
      },
    }), legacy.res, db.run)
    expect(legacy.out.status).toBe(200)
  })

  it('login errado é genérico; email repetido recusa; sair fecha só esta sessão', async () => {
    const db = fakeDb()
    const reg = await conta(db.run, {
      action: 'registar', email: 'a@exemplo.pt', password: 'palavra-passe-1',
    })
    expect(reg.status).toBe(200)
    expect(reg.body.villageId).toBeNull()

    const dup = await conta(db.run, {
      action: 'registar', email: 'A@exemplo.pt', password: 'outra-passe-123',
    })
    expect(dup.status).toBe(409)

    const wrongPw = await conta(db.run, {
      action: 'entrar', email: 'a@exemplo.pt', password: 'não-é-esta',
    })
    const noUser = await conta(db.run, {
      action: 'entrar', email: 'ninguem@exemplo.pt', password: 'não-é-esta',
    })
    expect(wrongPw.status).toBe(401)
    expect(noUser.status).toBe(401)
    expect(wrongPw.body.error).toBe(noUser.body.error)

    const login2 = await conta(db.run, {
      action: 'entrar', email: 'a@exemplo.pt', password: 'palavra-passe-1',
    })
    await conta(db.run, { action: 'sair', token: reg.body.token })
    const estado1 = await conta(db.run, { action: 'estado', token: reg.body.token })
    const estado2 = await conta(db.run, { action: 'estado', token: login2.body.token })
    expect(estado1.body.email).toBeNull()
    expect(estado2.body.email).toBe('a@exemplo.pt')
  })

  it('recuperação com código roda palavra-passe e código, fecha sessões antigas', async () => {
    const db = fakeDb()
    const reg = await conta(db.run, {
      action: 'registar', email: 'b@exemplo.pt', password: 'palavra-passe-1',
    })
    const bad = await conta(db.run, {
      action: 'recuperar', email: 'b@exemplo.pt',
      recoveryCode: 'aldeia-zzzz-zzzz-zzzz', password: 'palavra-passe-2',
    })
    expect(bad.status).toBe(401)

    const rec = await conta(db.run, {
      action: 'recuperar', email: 'b@exemplo.pt',
      recoveryCode: reg.body.recoveryCode, password: 'palavra-passe-2',
    })
    expect(rec.status).toBe(200)
    expect(rec.body.recoveryCode).not.toBe(reg.body.recoveryCode)
    // Sessão antiga fechada; palavra-passe antiga já não entra; a nova sim.
    const estado = await conta(db.run, { action: 'estado', token: reg.body.token })
    expect(estado.body.email).toBeNull()
    expect((await conta(db.run, {
      action: 'entrar', email: 'b@exemplo.pt', password: 'palavra-passe-1',
    })).status).toBe(401)
    expect((await conta(db.run, {
      action: 'entrar', email: 'b@exemplo.pt', password: 'palavra-passe-2',
    })).status).toBe(200)
    // Código usado não serve outra vez.
    expect((await conta(db.run, {
      action: 'recuperar', email: 'b@exemplo.pt',
      recoveryCode: reg.body.recoveryCode, password: 'palavra-passe-3',
    })).status).toBe(401)
    expect(hashToken(reg.body.recoveryCode)).not.toBe(
      db.users.get(reg.body.userId)!.recovery_hash)
  })
})
