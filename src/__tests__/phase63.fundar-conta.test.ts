// Regressão urgente: fundar nova aldeia e criar conta pareciam não
// funcionar em móvel/PWA. Causas cobertas: formulário longe do botão,
// confirmação nativa invisível, validação nativa fora do ecrã, registo
// não idempotente/sem retry e corridas que ressuscitavam a aldeia antiga.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import app from '../App.tsx?raw'
import setup from '../components/SetupMenu.tsx?raw'
import { handleConta } from '../../api/conta'
import { __resetSchemaForTests, type SqlRunner } from '../../api/_db'
import type { ApiRequest, ApiResponse } from '../../api/_brain'
import { registerAccount } from '../engine/cloud'

function fakeRes() {
  const out: { status: number; body: any } = { status: 0, body: null }
  const res: ApiResponse = {
    status(code) { out.status = code; return res },
    json(body) { out.body = body },
    setHeader() { /* noop */ },
  }
  return { res, out }
}

let ip = 100
async function conta(run: SqlRunner, body: Record<string, unknown>) {
  const { res, out } = fakeRes()
  await handleConta({
    method: 'POST', body,
    headers: {
      origin: 'https://village-history.vercel.app',
      host: 'village-history.vercel.app', 'x-real-ip': `10.1.0.${++ip}`,
    },
  } as ApiRequest, res, run)
  return out
}

function fakeDb() {
  const users = new Map<string, any>()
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
        id: params[0], token_hash: params[1], email: null,
        password_hash: null, recovery_hash: null,
      })
      return { rows: [] }
    }
    if (q.startsWith('UPDATE utilizadores SET email')) {
      const u = users.get(String(params[0]))
      u.email = params[1]; u.password_hash = params[2]; u.recovery_hash = params[3]
      return { rows: [] }
    }
    if (q.startsWith('SELECT id FROM aldeias WHERE owner_id')) return { rows: [] }
    if (q.startsWith('INSERT INTO sessoes')) return { rows: [] }
    if (q.startsWith('DELETE FROM sessoes')) return { rows: [] }
    if (q.startsWith('UPDATE utilizadores SET last_seen_at')) return { rows: [] }
    throw new Error(`SQL não simulado: ${q.slice(0, 80)}`)
  }
  return run
}

describe('phase63 fundar + conta', () => {
  beforeEach(() => __resetSchemaForTests())

  it('formulário de fundação logo após o botão; conta antes das vizinhas', () => {
    const toggle = setup.indexOf('Fundar uma nova aldeia')
    const form = setup.indexOf('id="configuracao-fundacao"')
    const account = setup.indexOf('👤 A tua conta')
    const neighbors = setup.indexOf('🧭 Aldeias vizinhas')
    expect(toggle).toBeGreaterThan(-1)
    expect(form).toBeGreaterThan(toggle)
    expect(form).toBeLessThan(account)
    expect(account).toBeLessThan(neighbors)
    expect(setup).toContain("scrollIntoView({ behavior: 'smooth', block: 'start' })")
  })

  it('sem window.confirm; confirmação inline e erros visíveis', () => {
    expect(setup).not.toContain('window.confirm')
    expect(setup).toContain('id="setup-create-confirm"')
    expect(setup).toContain('Sim, fundar')
    expect(setup).toContain('id="setup-create-feedback"')
    expect(setup).toContain('id="setup-account-feedback"')
    expect(setup).toContain('A palavra-passe precisa de pelo menos 8 caracteres')
    expect(setup).toContain('noValidate')
  })

  it('geração impede aldeia antiga de ressuscitar após fundar', () => {
    expect(app).toContain('villageGenerationRef')
    expect(app).toContain('pendingVillageRef')
    expect(app).toContain('if (!stillCurrent()) return')
    expect(app).toContain('generation !== villageGenerationRef.current')
    const create = app.slice(app.indexOf('const handleCreateVillage'),
      app.indexOf('if (showLanding)'))
    expect(create.indexOf('villageDeletedRef.current = true'))
      .toBeLessThan(create.indexOf('await clearSavedWorld()'))
    expect(create).toContain('clearRevision()')
  })

  it('registo repetido com palavra-passe certa inicia sessão', async () => {
    const run = fakeDb()
    const first = await conta(run, {
      action: 'registar', email: 'teste@exemplo.pt', password: 'palavra-passe-1',
    })
    expect(first.status).toBe(200)
    expect(first.body.recoveryCode).toBeTruthy()
    const again = await conta(run, {
      action: 'registar', email: 'teste@exemplo.pt', password: 'palavra-passe-1',
    })
    expect(again.status).toBe(200)
    expect(again.body.alreadyRegistered).toBe(true)
    expect(again.body.userId).toBe(first.body.userId)
    const wrong = await conta(run, {
      action: 'registar', email: 'teste@exemplo.pt', password: 'outra-passe-123',
    })
    expect(wrong.status).toBe(409)
  })

  it('cliente repete registo uma vez após 502', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ ok: false, error: 'db_unavailable' }), { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, userId: 'utilizador_teste123', token: 'sessao_abcdefghijklmnopqrstuv',
        email: 'teste@exemplo.pt', villageId: null, alreadyRegistered: true,
      }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      const outcome = await registerAccount('teste@exemplo.pt', 'palavra-passe-1', null)
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(outcome.kind).toBe('ok')
      if (outcome.kind === 'ok') expect(outcome.result.alreadyRegistered).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
