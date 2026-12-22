// Rede multi-aldeia (Neon): validação, snapshot público, token,
// handler com SQL simulado (sem rede) e código de ligação.
import { describe, expect, it, beforeEach } from 'vitest'
import {
  hashToken, isDbConfigured, neonSqlEndpoint, parseSaveInput,
  publicSnapshot, tokenMatches, __resetSchemaForTests, type SqlRunner,
} from '../../api/_db'
import { handleAldeias } from '../../api/aldeias'
import type { ApiRequest, ApiResponse } from '../../api/_brain'
import { createInitialWorld } from '../engine/simulation'
import { cloudStateCopy, decodePairingCode, encodePairingCode } from '../engine/cloud'

const TOKEN = 'segredo_abcdefghijklmnopqrstuvwx'

function fakeRes() {
  const out: { status: number; body: unknown } = { status: 0, body: null }
  const res: ApiResponse = {
    status(code) { out.status = code; return res },
    json(body) { out.body = body },
    setHeader() { /* noop */ },
  }
  return { res, out }
}

function req(partial: Partial<ApiRequest> & { url?: string }): ApiRequest {
  return {
    method: 'GET',
    headers: { origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app' },
    ...partial,
  } as ApiRequest
}

/** SQL simulado em memória: utilizadores + aldeias. */
function fakeDb() {
  const users = new Map<string, { id: string; token_hash: string }>()
  const villages = new Map<string, Record<string, unknown>>()
  const run: SqlRunner = async (query, params = []) => {
    const q = query.replace(/\s+/g, ' ')
    if (q.startsWith('CREATE') || q.startsWith('ALTER')) return { rows: [] }
    if (q.includes('DISTINCT ON (owner_id)')) {
      return { rows: [...villages.values()].map((v) => ({
        id: v.id, name: v.name, biome: v.biome, population: v.population,
        specialties: v.specialties, lacks: v.lacks,
        layout_fingerprint: v.layout_fingerprint, updated_at: v.updated_at,
      })) }
    }
    if (q.includes('SELECT public_snapshot')) {
      const v = villages.get(String(params[0]))
      return { rows: v ? [{ public_snapshot: v.public_snapshot, updated_at: v.updated_at }] : [] }
    }
    if (q.includes('SELECT a.id, a.owner_id, a.revision, a.total_ticks, a.state')) {
      const v = villages.get(String(params[0]))
      if (!v) return { rows: [] }
      return { rows: [{ ...v, token_hash: users.get(String(v.owner_id))?.token_hash }] }
    }
    if (q.includes('SELECT a.id, a.owner_id, a.revision, a.total_ticks, u.token_hash')) {
      const v = villages.get(String(params[0]))
      if (!v) return { rows: [] }
      return { rows: [{
        id: v.id, owner_id: v.owner_id, revision: v.revision,
        total_ticks: v.total_ticks,
        token_hash: users.get(String(v.owner_id))?.token_hash,
      }] }
    }
    if (q.startsWith('SELECT id, token_hash FROM utilizadores')) {
      const u = users.get(String(params[0]))
      return { rows: u ? [u] : [] }
    }
    if (q.startsWith('INSERT INTO utilizadores')) {
      if (!users.has(String(params[0]))) {
        users.set(String(params[0]), { id: String(params[0]), token_hash: String(params[1]) })
      }
      return { rows: [] }
    }
    if (q.startsWith('INSERT INTO aldeias')) {
      const [id, owner_id, name, biome, population, layout_seed, layout_fingerprint,
        specialties, lacks, state, public_snapshot, total_ticks] = params
      const prev = villages.get(String(id))
      const revision = prev ? Number(prev.revision) + 1 : 1
      villages.set(String(id), {
        id, owner_id, name, biome, population, layout_seed, layout_fingerprint,
        specialties: JSON.parse(String(specialties)), lacks: JSON.parse(String(lacks)),
        state: JSON.parse(String(state)), public_snapshot: JSON.parse(String(public_snapshot)),
        revision, total_ticks, updated_at: '2026-12-22T15:30:00.000Z',
      })
      return { rows: [{ revision }] }
    }
    if (q.startsWith('UPDATE utilizadores')) return { rows: [] }
    if (q.startsWith('DELETE FROM aldeias')) { villages.delete(String(params[0])); return { rows: [] } }
    throw new Error(`query inesperada: ${q.slice(0, 80)}`)
  }
  return { run, users, villages }
}

function saveBody(world = createInitialWorld(undefined, 42, new Date('2026-12-22T10:00:00Z'))) {
  return {
    userId: 'utilizador_teste123',
    villageId: world.villageProfile?.id ?? 'aldeia_teste',
    token: TOKEN,
    baseRevision: null,
    state: cloudStateCopy(world) as unknown as Record<string, unknown>,
  }
}

describe('phase54 rede multi-aldeia (Neon)', () => {
  beforeEach(() => __resetSchemaForTests())

  it('endpoint HTTP do Neon deriva da connection string sem a expor', () => {
    expect(neonSqlEndpoint('postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/db?sslmode=require'))
      .toBe('https://api.eu-central-1.aws.neon.tech/sql')
    expect(isDbConfigured({})).toBe(false)
    expect(isDbConfigured({ DATABASE_URL: 'postgresql://u:p@ep-x.neon.tech/db' })).toBe(true)
    expect(isDbConfigured({ DATABASE_URL: 'https://exemplo' })).toBe(false)
  })

  it('token só em hash e comparação segura', () => {
    const hash = hashToken(TOKEN)
    expect(hash).not.toContain(TOKEN)
    expect(tokenMatches(TOKEN, hash)).toBe(true)
    expect(tokenMatches('segredo_errado1234567890abcd', hash)).toBe(false)
  })

  it('snapshot público não leva dinheiro/memórias/estado completo', () => {
    const world = createInitialWorld(undefined, 7, new Date('2026-12-22T10:00:00Z'))
    const snap = publicSnapshot(world as unknown as Record<string, unknown>)
    const text = JSON.stringify(snap)
    expect(snap.name).toBe(world.villageName)
    expect(Array.isArray(snap.locations)).toBe(true)
    expect(text).not.toContain('money')
    expect(text).not.toContain('memories')
    expect(text).not.toContain('relationships')
  })

  it('validação rejeita saves inválidos', () => {
    expect(parseSaveInput({})).toBeNull()
    expect(parseSaveInput({ ...saveBody(), token: 'curto' })).toBeNull()
    expect(parseSaveInput({ ...saveBody(), state: { clock: {} } })).toBeNull()
    expect(parseSaveInput(saveBody())).not.toBeNull()
  })

  it('guardar, listar, visitar e carregar com token; sem token não carrega', async () => {
    const db = fakeDb()
    const body = saveBody()

    let { res, out } = fakeRes()
    await handleAldeias(req({ method: 'POST', body }), res, db.run)
    expect(out.status).toBe(200)
    expect((out.body as { revision: number }).revision).toBe(1)
    // Token nunca em claro na "base de dados"
    expect(JSON.stringify([...db.users.values()])).not.toContain(TOKEN)

    ;({ res, out } = fakeRes())
    await handleAldeias(req({ method: 'GET' }), res, db.run)
    const list = out.body as { configured: boolean; villages: { name: string }[] }
    expect(list.configured).toBe(true)
    expect(list.villages).toHaveLength(1)

    ;({ res, out } = fakeRes())
    await handleAldeias(req({ method: 'GET', url: `/api/aldeias?id=${body.villageId}` }), res, db.run)
    expect(out.status).toBe(200)
    expect((out.body as { village: { name: string } }).village.name).toBeTruthy()

    ;({ res, out } = fakeRes())
    await handleAldeias(req({ method: 'GET', url: `/api/aldeias?id=${body.villageId}&full=1` }), res, db.run)
    expect(out.status).toBe(401)

    ;({ res, out } = fakeRes())
    await handleAldeias(req({
      method: 'GET', url: `/api/aldeias?id=${body.villageId}&full=1`,
      headers: {
        origin: 'https://village-history.vercel.app',
        host: 'village-history.vercel.app',
        'x-village-token': TOKEN,
      },
    }), res, db.run)
    expect(out.status).toBe(200)
    expect((out.body as { state: { villageName: string } }).state.villageName).toBeTruthy()

    // Apagar só com o token do dono
    ;({ res, out } = fakeRes())
    await handleAldeias(req({
      method: 'DELETE', url: `/api/aldeias?id=${body.villageId}`,
      headers: { origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app' },
    }), res, db.run)
    expect(out.status).toBe(400)
    ;({ res, out } = fakeRes())
    await handleAldeias(req({
      method: 'DELETE', url: `/api/aldeias?id=${body.villageId}`,
      headers: {
        origin: 'https://village-history.vercel.app',
        host: 'village-history.vercel.app',
        'x-village-token': TOKEN,
      },
    }), res, db.run)
    expect(out.status).toBe(200)
    expect(db.villages.size).toBe(0)
  })

  it('token errado não sobrescreve; conflito de revisão devolve 409', async () => {
    const db = fakeDb()
    const body = saveBody()
    let { res, out } = fakeRes()
    await handleAldeias(req({ method: 'POST', body }), res, db.run)
    expect(out.status).toBe(200)

    ;({ res, out } = fakeRes())
    await handleAldeias(req({
      method: 'POST',
      body: { ...body, token: 'segredo_outro1234567890abcdef' },
    }), res, db.run)
    expect(out.status).toBe(403)

    // Outro aparelho gravou revisão 2 com mais progresso; base antiga -> 409
    const ahead = { ...saveBody(), villageId: body.villageId }
    ;(ahead.state.clock as { totalTicks: number }).totalTicks += 48
    ;({ res, out } = fakeRes())
    await handleAldeias(req({ method: 'POST', body: { ...ahead, baseRevision: 1 } }), res, db.run)
    expect(out.status).toBe(200)

    ;({ res, out } = fakeRes())
    await handleAldeias(req({ method: 'POST', body: { ...body, baseRevision: 1 } }), res, db.run)
    expect(out.status).toBe(409)
  })

  it('sem DATABASE_URL: configured:false (fallback local)', async () => {
    const { res, out } = fakeRes()
    await handleAldeias(req({ method: 'GET' }), res, null)
    expect(out.status).toBe(200)
    expect(out.body).toMatchObject({ configured: false, villages: [] })
  })

  it('origem estranha é recusada', async () => {
    const db = fakeDb()
    const { res, out } = fakeRes()
    await handleAldeias(req({
      method: 'GET',
      headers: { origin: 'https://evil.example', host: 'village-history.vercel.app' },
    }), res, db.run)
    expect(out.status).toBe(403)
  })

  it('código de ligação faz round-trip e rejeita lixo', () => {
    const identity = { userId: 'utilizador_abc123', token: TOKEN, villageId: 'aldeia_valadares_x1' }
    const code = encodePairingCode(identity)
    expect(code).toBeTruthy()
    expect(decodePairingCode(code!)).toEqual(identity)
    expect(decodePairingCode('não é código')).toBeNull()
    expect(encodePairingCode({ ...identity, villageId: null })).toBeNull()
  })

  it('cópia para a nuvem retira fotos pesadas', () => {
    const world = createInitialWorld(undefined, 3, new Date('2026-12-22T10:00:00Z'))
    world.photos = [{ id: 'p1', dateKey: '2026-12-22', label: 'x', year: 2026, month: 12, day: 22, caption: 'teste', dataUrl: 'data:image/jpeg;base64,' + 'a'.repeat(5000) }]
    expect(cloudStateCopy(world).photos).toEqual([])
    expect(world.photos).toHaveLength(1)
  })
})
