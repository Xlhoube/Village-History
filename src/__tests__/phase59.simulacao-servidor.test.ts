// Simulação no servidor (opt-in): motor puro avança só o tempo real
// devido, lock anti-duplo-avanço, conflito com aparelho descarta,
// push dos eventos especiais, handler agendável + opt-in com token.
import { describe, expect, it, beforeEach } from 'vitest'
import vercelJson from '../../vercel.json?raw'
import configModal from '../components/ConfigModal.tsx?raw'
import { createInitialWorld } from '../engine/simulation'
import {
  advanceVillageOnServer, owedTicks, SERVER_SIM_MAX_TICKS_PER_RUN,
} from '../engine/serverSim'
import { REAL_MS_PER_SIMULATED_HOUR } from '../engine/config'
import { hashToken, __resetSchemaForTests, type SqlRunner } from '../../api/_db'
import { runServerSimulation } from '../../api/_simulacao'
import { handleSimulacao } from '../../api/simulacao'
import { __resetVapidCacheForTests, type PushSender } from '../../api/_push'
import type { ApiRequest, ApiResponse } from '../../api/_brain'
// Bundle gerado que a função serverless realmente corre
// (tipos em api/_engine.d.mts).
import * as engineBundle from '../../api/_engine.mjs'

const TOKEN = 'segredo_abcdefghijklmnopqrstuvwx'
const NOW = Date.UTC(2026, 11, 22, 16, 0, 0)

function worldHoursAgo(hours: number) {
  const world = createInitialWorld({}, 42, new Date(2026, 11, 22, 10))
  world.lastRealTimestampMs = NOW - hours * 3_600_000
  return world
}

describe('motor puro no servidor', () => {
  it('avança 1 dia simulado por hora real devida e não repete', () => {
    const world = worldHoursAgo(3)
    expect(owedTicks(world, NOW)).toBe(72)
    const first = advanceVillageOnServer(world, NOW)
    expect(first.ticksRun).toBe(72)
    expect(world.clock.totalTicks).toBe(72)
    // Segunda corrida no mesmo instante: nada devido, nada a dobrar.
    const second = advanceVillageOnServer(world, NOW)
    expect(second.ticksRun).toBe(0)
    expect(world.clock.totalTicks).toBe(72)
  })

  it('aparelho aberto (âncora fresca) não tem tempo devido', () => {
    const world = worldHoursAgo(0)
    world.lastRealTimestampMs = NOW - 60_000
    expect(advanceVillageOnServer(world, NOW).ticksRun).toBe(0)
  })

  it('teto por corrida guarda o resto devido para a próxima', () => {
    const world = worldHoursAgo(24 * 40) // 40 dias reais fechada
    const run = advanceVillageOnServer(world, NOW)
    expect(run.ticksRun).toBe(SERVER_SIM_MAX_TICKS_PER_RUN)
    expect(owedTicks(world, NOW)).toBe(24 * 24 * 40 - SERVER_SIM_MAX_TICKS_PER_RUN)
    // A âncora só andou os ticks corridos (resto dentro da hora fica).
    expect(world.lastRealTimestampMs).toBe(
      NOW - 24 * 40 * 3_600_000 + SERVER_SIM_MAX_TICKS_PER_RUN * REAL_MS_PER_SIMULATED_HOUR,
    )
  })

  it('bundle gerado (api/_engine.mjs) avança igual ao motor fonte', () => {
    const world = worldHoursAgo(1)
    const result = engineBundle.advanceVillageOnServer(
      JSON.parse(JSON.stringify(world)), NOW,
    )
    expect(result.ticksRun).toBe(24)
    expect(engineBundle.SERVER_SIM_MAX_TICKS_PER_RUN).toBe(SERVER_SIM_MAX_TICKS_PER_RUN)
  })
})

// --- SQL simulado -----------------------------------------------------------

interface FakeVillage {
  id: string
  name: string
  revision: number
  totalTicks: number
  state: Record<string, unknown>
  enabled: boolean
  lastRealTs: number | null
  lockToken: string | null
  lockUntilMs: number | null
  lastServerSimAt: string | null
}

function fakeDb(villages: FakeVillage[]) {
  const byId = new Map(villages.map((v) => [v.id, v]))
  const pushLog = new Set<string>()
  const state = { conflictOnSave: false }
  const run: SqlRunner = async (query, params = []) => {
    const q = query.replace(/\s+/g, ' ')
    if (q.startsWith('CREATE') || q.startsWith('ALTER')) return { rows: [] }
    if (q.startsWith('SELECT id, revision FROM aldeias')) {
      const idleBefore = Number(params[0])
      const rows = villages
        .filter((v) => v.enabled && v.lastRealTs !== null && v.lastRealTs < idleBefore &&
          (v.lockUntilMs === null || v.lockUntilMs < NOW))
        .sort((a, b) => (a.lastRealTs ?? 0) - (b.lastRealTs ?? 0))
        .slice(0, Number(params[1]))
        .map((v) => ({ id: v.id, revision: v.revision }))
      return { rows }
    }
    if (q.startsWith('UPDATE aldeias SET sim_lock_token = $2')) {
      const v = byId.get(String(params[0]))
      if (!v || !v.enabled || v.revision !== Number(params[3]) ||
          (v.lockUntilMs !== null && v.lockUntilMs >= NOW)) return { rows: [] }
      v.lockToken = String(params[1])
      v.lockUntilMs = NOW + Number(params[2]) * 60_000
      return {
        rows: [{
          id: v.id, name: v.name, revision: v.revision,
          state: structuredClone(v.state),
        }],
      }
    }
    if (q.startsWith('UPDATE aldeias SET name = $3')) {
      const v = byId.get(String(params[0]))
      if (!v || state.conflictOnSave || v.revision !== Number(params[1]) ||
          v.lockToken !== String(params[8]) || !v.enabled) return { rows: [] }
      v.state = JSON.parse(String(params[4])) as Record<string, unknown>
      v.totalTicks = Number(params[6])
      v.lastRealTs = params[7] === null ? null : Number(params[7])
      v.revision += 1
      v.lockToken = null
      v.lockUntilMs = null
      v.lastServerSimAt = new Date(NOW).toISOString()
      return { rows: [{ revision: v.revision }] }
    }
    if (q.startsWith('UPDATE aldeias SET sim_lock_token = NULL')) {
      const v = byId.get(String(params[0]))
      if (v && v.lockToken === String(params[1])) {
        v.lockToken = null
        v.lockUntilMs = null
      }
      return { rows: [] }
    }
    if (q.includes('FROM aldeias a JOIN utilizadores')) {
      const v = byId.get(String(params[0]))
      if (!v) return { rows: [] }
      return {
        rows: [{
          id: v.id,
          server_sim_enabled: v.enabled,
          last_server_sim_at: v.lastServerSimAt,
          anchor: String((v.state as { lastRealTimestampMs?: number }).lastRealTimestampMs ?? ''),
          token_hash: hashToken(TOKEN),
        }],
      }
    }
    if (q.startsWith('UPDATE aldeias SET server_sim_enabled')) {
      const v = byId.get(String(params[0]))
      if (v) {
        v.enabled = params[1] === true
        if (v.lastRealTs === null && params[2] !== null) v.lastRealTs = Number(params[2])
      }
      return { rows: [] }
    }
    if (q.includes('FROM push_subscriptions')) {
      return {
        rows: [{
          endpoint_hash: 'hash1',
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
          p256dh: 'BExampleKey_abcdefghijklmnopqrstuvwxyz0123456789ABCD',
          auth: 'authSecret_123456',
          prefs: { enabled: true, types: {} },
        }],
      }
    }
    if (q.includes('COUNT(*) AS n FROM push_log')) return { rows: [{ n: 0 }] }
    if (q.startsWith('INSERT INTO push_log')) {
      const key = `${params[0]}:${params[1]}`
      if (pushLog.has(key)) return { rows: [] }
      pushLog.add(key)
      return { rows: [{ dedupe_key: params[1] }] }
    }
    if (q.startsWith('SELECT public_key, private_key FROM push_config')) {
      return { rows: [{ public_key: 'BPubKey_abc', private_key: 'privKey_abc' }] }
    }
    if (q.startsWith('DELETE FROM push_log')) return { rows: [] }
    throw new Error(`SQL não simulado: ${q.slice(0, 90)}`)
  }
  return { run, byId, state }
}

function fakeVillage(id: string, hoursAgo: number, enabled: boolean): FakeVillage {
  const world = worldHoursAgo(hoursAgo)
  return {
    id,
    name: world.villageName,
    revision: 5,
    totalTicks: world.clock.totalTicks,
    state: JSON.parse(JSON.stringify(world)) as Record<string, unknown>,
    enabled,
    lastRealTs: world.lastRealTimestampMs,
    lockToken: null,
    lockUntilMs: null,
    lastServerSimAt: null,
  }
}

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

describe('corrida do servidor (Neon simulada)', () => {
  beforeEach(() => {
    __resetSchemaForTests()
    __resetVapidCacheForTests()
  })

  it('só avança aldeias com opt-in; sem opt-in fica intacta', async () => {
    const on = fakeVillage('aldeia_on', 2, true)
    const off = fakeVillage('aldeia_off', 2, false)
    const db = fakeDb([on, off])
    const result = await runServerSimulation(db.run, { nowMs: NOW })
    expect(result.advanced).toBe(1)
    expect(result.ticksRun).toBe(48)
    expect(on.totalTicks).toBe(48)
    expect(on.revision).toBe(6)
    expect(on.lockToken).toBeNull()
    expect(off.totalTicks).toBe(0)
    expect(off.revision).toBe(5)
    // Repetir no mesmo instante não avança a dobrar.
    const again = await runServerSimulation(db.run, { nowMs: NOW })
    expect(again.advanced).toBe(0)
    expect(on.totalTicks).toBe(48)
  })

  it('lock ativo de outra corrida impede avanço', async () => {
    const v = fakeVillage('aldeia_lock', 2, true)
    v.lockToken = 'outra-corrida'
    v.lockUntilMs = NOW + 5 * 60_000
    const db = fakeDb([v])
    const result = await runServerSimulation(db.run, { nowMs: NOW })
    expect(result.advanced).toBe(0)
    expect(v.totalTicks).toBe(0)
  })

  it('aparelho gravou entretanto: resultado do servidor é descartado', async () => {
    const v = fakeVillage('aldeia_conflito', 2, true)
    const db = fakeDb([v])
    db.state.conflictOnSave = true
    const result = await runServerSimulation(db.run, { nowMs: NOW })
    expect(result.advanced).toBe(0)
    expect(result.results[0].outcome).toBe('conflict')
    expect(v.totalTicks).toBe(0)
    expect(v.revision).toBe(5)
  })

  it('eventos especiais do avanço vão por push', async () => {
    const v = fakeVillage('aldeia_push', 2, true)
    const db = fakeDb([v])
    const sent: string[] = []
    const sender: PushSender = async (_sub, payload) => { sent.push(payload) }
    const result = await runServerSimulation(db.run, {
      nowMs: NOW,
      sender,
      advance: (state) => {
        const diary = state.diary as Record<string, unknown>[]
        diary.unshift({
          id: 'diario_novo_1', category: 'nascimento',
          title: 'Nascimento de Maria', text: 'Nasceu uma menina em Valadares.',
        })
        ;(state.clock as { totalTicks: number }).totalTicks += 48
        state.lastRealTimestampMs = NOW
        return { ticksRun: 48, totalTicks: 48 }
      },
    })
    expect(result.advanced).toBe(1)
    expect(result.pushSent).toBe(1)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('Nascimento de Maria')
  })
})

describe('handler /api/simulacao', () => {
  beforeEach(() => {
    __resetSchemaForTests()
    __resetVapidCacheForTests()
  })

  it('GET agendável avança e devolve só contagens', async () => {
    const v = fakeVillage('aldeia_cron', 1, true)
    const db = fakeDb([v])
    const { res, out } = fakeRes()
    await handleSimulacao(req({ method: 'GET' }), res, db.run)
    // O handler usa o relógio real: a âncora de teste está no passado
    // face a ele, por isso avança pelo menos o dia devido.
    expect(out.status).toBe(200)
    const body = out.body as Record<string, unknown>
    expect(body.ok).toBe(true)
    expect(body.advanced).toBe(1)
    expect(JSON.stringify(body)).not.toContain('aldeia_cron')
  })

  it('opt-in exige token do dono e liga/desliga', async () => {
    const v = fakeVillage('aldeia_optin', 0, false)
    const db = fakeDb([v])
    const bad = fakeRes()
    await handleSimulacao(req({
      method: 'POST',
      body: { action: 'ativar', villageId: 'aldeia_optin', token: 'segredo_errado_abcdefghijklmnop' },
    }), bad.res, db.run)
    expect(bad.out.status).toBe(403)
    expect(v.enabled).toBe(false)

    const good = fakeRes()
    await handleSimulacao(req({
      method: 'POST',
      body: { action: 'ativar', villageId: 'aldeia_optin', token: TOKEN },
    }), good.res, db.run)
    expect(good.out.status).toBe(200)
    expect((good.out.body as { enabled: boolean }).enabled).toBe(true)
    expect(v.enabled).toBe(true)

    const off = fakeRes()
    await handleSimulacao(req({
      method: 'POST',
      body: { action: 'desativar', villageId: 'aldeia_optin', token: TOKEN },
    }), off.res, db.run)
    expect(v.enabled).toBe(false)
  })

  it('sem Neon devolve configured:false (fallback local)', async () => {
    const { res, out } = fakeRes()
    await handleSimulacao(req({ method: 'GET' }), res, null)
    expect(out.status).toBe(200)
    expect((out.body as { configured: boolean }).configured).toBe(false)
  })

  it('agendamento horário no vercel.json e toggle nas Definições', () => {
    const cfg = JSON.parse(vercelJson) as {
      schedules?: Record<string, { schedule: string; path: string }>
    }
    const schedule = cfg.schedules?.['aldeia-viva-servidor']
    expect(schedule?.schedule).toBe('0 * * * *')
    expect(schedule?.path).toBe('/api/simulacao')
    expect(configModal).toContain('Aldeia viva no servidor')
    expect(configModal).toContain('Desligado por defeito')
  })
})
