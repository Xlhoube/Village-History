// Interação entre aldeias: comércio entre biomas, migrações com
// consentimento, ideias/rumores, fallback procedural e API /api/trocas
// com SQL simulado (validação, limites, só recetora resolve).
import { describe, expect, it, beforeEach } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import {
  applyIncomingExchange, applyOutgoingSent, ensureInterVillage,
  planOutgoingExchanges, proceduralPartners, setRealPartners,
  tradePrice, transportBetween,
} from '../engine/interactions'
import { parseExchangeInput, handleTrocas } from '../../api/trocas'
import { hashToken, __resetSchemaForTests, type SqlRunner } from '../../api/_db'
import type { ApiRequest, ApiResponse } from '../../api/_brain'
import type { PartnerVillage, VillageExchange } from '../types/simulation'

const TOKEN = 'segredo_abcdefghijklmnopqrstuvwx'
const TOKEN2 = 'segredo_zyxwvutsrqponmlkjihgfedc'

function partner(partial: Partial<PartnerVillage>): PartnerVillage {
  return {
    id: 'aldeia_parceira1', name: 'Alto da Serra', biome: 'montanha',
    specialties: ['queijo', 'leite', 'lã'], lacks: ['peixe', 'marisco', 'cereais'],
    population: 18, real: true, ...partial,
  }
}

describe('phase55 interação entre aldeias', () => {
  it('transporte e preço com escassez', () => {
    expect(transportBetween('costa', 'costa')).toBe('barco')
    expect(transportBetween('costa', 'montanha')).toBe('comboio')
    expect(transportBetween('planicie', 'floresta')).toBe('autocarro')
    expect(tradePrice('peixe', 20, true, 100)).toBeGreaterThan(tradePrice('peixe', 20, false, 100))
    expect(tradePrice('queijo', 60, true, 10)).toBeLessThanOrEqual(900)
  })

  it('comércio: exporta excedente para quem falta e deduz stock', () => {
    const world = createInitialWorld(undefined, 42, new Date('2026-12-22T10:00:00Z'))
    world.villageProfile!.resources.peixe = 200
    const drafts = planOutgoingExchanges(world, [partner({})])
    const trade = drafts.find((d) => d.kind === 'comercio')
    expect(trade?.good).toBe('peixe')
    expect(trade?.transport).toBe('comboio')
    applyOutgoingSent(world, trade!, 'troca_teste1')
    expect(world.villageProfile!.resources.peixe).toBeLessThan(200)
    expect(world.diary.some((d) => d.title.includes('Exportação'))).toBe(true)
    expect(world.wallPosts?.some((p) => p.text.includes('Alto da Serra'))).toBe(true)
  })

  it('comércio recebido: aceita se precisa e tem orçamento; recusa sem necessidade', () => {
    const world = createInitialWorld(undefined, 7, new Date('2026-12-22T10:00:00Z'))
    world.villageProfile!.resources.queijo = 0
    const incoming: VillageExchange = {
      id: 'troca_in1', kind: 'comercio',
      fromVillageId: 'aldeia_parceira1', fromVillageName: 'Alto da Serra',
      fromBiome: 'montanha', toVillageId: world.villageProfile!.id,
      toVillageName: world.villageName,
      good: 'queijo', quantity: 20, price: 150, transport: 'comboio',
    }
    const verdict = applyIncomingExchange(world, incoming)
    expect(verdict.accepted).toBe(true)
    expect(world.villageProfile!.resources.queijo).toBe(20)
    // Repetir não duplica.
    expect(applyIncomingExchange(world, incoming).accepted).toBe(true)
    expect(world.villageProfile!.resources.queijo).toBe(20)
    // Sem necessidade (stock cheio e não é falta declarada... queijo é
    // falta da costa; usar peixe, especialidade, com stock alto).
    world.villageProfile!.resources.peixe = 300
    const unwanted = applyIncomingExchange(world, {
      ...incoming, id: 'troca_in2', good: 'peixe', price: 50,
    })
    expect(unwanted.accepted).toBe(false)
  })

  it('migração: sai com memória, entra noutra aldeia como residente', () => {
    const origin = createInitialWorld(undefined, 11, new Date('2026-12-22T10:00:00Z'))
    const dest = createInitialWorld(
      { biome: 'montanha' }, 12, new Date('2026-12-22T10:00:00Z'), 'Alto da Serra')
    const candidate = origin.residents.find((r) => r.age >= 19 && r.age <= 45 && !r.partnerId)!
    candidate.workplaceServiceId = null
    candidate.mood = 10
    const drafts = planOutgoingExchanges(origin, [partner({ population: 12 })])
    const mig = drafts.find((d) => d.kind === 'migracao')
    expect(mig?.resident?.id).toBe(candidate.id)
    applyOutgoingSent(origin, mig!, 'troca_mig1')
    expect(origin.residents.find((r) => r.id === candidate.id)?.emigrated).toBe(true)

    const before = dest.residents.filter((r) => r.alive && !r.emigrated).length
    const verdict = applyIncomingExchange(dest, { ...mig!, id: 'troca_mig1' })
    expect(verdict, verdict.reason).toMatchObject({ accepted: true })
    const arrived = dest.residents.find((r) =>
      r.memories.some((m) => m.summary.includes('Mudei-me')))
    expect(arrived).toBeTruthy()
    expect(arrived!.memories.some((m) => m.summary.includes('Mudei-me'))).toBe(true)
    expect(dest.residents.filter((r) => r.alive && !r.emigrated).length).toBe(before + 1)
    expect(dest.diary.some((d) => d.title.includes('Novo habitante'))).toBe(true)
  })

  it('ideia recebida vira rumor, mural e notícia', () => {
    const world = createInitialWorld(undefined, 3, new Date('2026-12-22T10:00:00Z'))
    const verdict = applyIncomingExchange(world, {
      id: 'troca_ideia1', kind: 'ideia',
      fromVillageId: 'aldeia_parceira1', fromVillageName: 'Alto da Serra',
      fromBiome: 'montanha', toVillageId: world.villageProfile!.id,
      toVillageName: world.villageName,
      text: 'Festa da praça com produtos de cada bioma. Quem alinha?',
      authorName: 'Marta Queijeira',
    })
    expect(verdict.accepted).toBe(true)
    expect(world.rumors.some((r) => r.currentText.includes('Festa da praça'))).toBe(true)
    expect(world.wallPosts?.some((p) => p.text.includes('Alto da Serra'))).toBe(true)
  })

  it('fallback procedural: sem rede, produção e mercado local mexem', () => {
    const world = createInitialWorld(undefined, 21, new Date('2026-12-22T10:00:00Z'))
    world.villageProfile!.resources.peixe = 300
    const partners = proceduralPartners(world)
    expect(partners.length).toBe(4)
    expect(partners.every((p) => !p.real)).toBe(true)
    stepTicks(world, 24 * 14)
    const iv = ensureInterVillage(world)
    // Em 14 dias houve produção/consumo e pelo menos registo de troca
    // local ou receita; a aldeia não rebentou.
    expect(world.residents.filter((r) => r.alive).length).toBeGreaterThan(0)
    expect(iv.log.length + iv.totalTradeRevenue).toBeGreaterThan(0)
  })

  it('parceiras reais substituem procedurais e ficam no perfil', () => {
    const world = createInitialWorld(undefined, 5, new Date('2026-12-22T10:00:00Z'))
    setRealPartners(world, [partner({})])
    expect(world.villageProfile!.tradePartners).toContain('aldeia_parceira1')
    expect(ensureInterVillage(world).partners[0].real).toBe(true)
  })

  it('validação do servidor rejeita payloads abusivos', () => {
    expect(parseExchangeInput({ kind: 'comercio', toVillageId: 'aldeia_x12345', good: 'ouro', quantity: 10, price: 10 })).toBeNull()
    expect(parseExchangeInput({ kind: 'comercio', toVillageId: 'aldeia_x12345', good: 'peixe', quantity: 9999, price: 10 })).toBeNull()
    expect(parseExchangeInput({ kind: 'comercio', toVillageId: 'aldeia_x12345', good: 'peixe', quantity: 10, price: 99999 })).toBeNull()
    expect(parseExchangeInput({ kind: 'migracao', toVillageId: 'aldeia_x12345', resident: { id: 'r1', name: 'Miúdo', age: 9, money: 0 } })).toBeNull()
    expect(parseExchangeInput({ kind: 'ideia', toVillageId: 'aldeia_x12345', text: 'oi' })).toBeNull()
    expect(parseExchangeInput({ kind: 'comercio', toVillageId: 'aldeia_x12345', good: 'peixe', quantity: 20, price: 120, transport: 'comboio' })).not.toBeNull()
  })
})

// --- API com SQL simulado ---------------------------------------------------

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
    method: 'GET',
    headers: { origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app' },
    ...partial,
  } as ApiRequest
}

function fakeDb() {
  const villages = new Map<string, any>([
    ['aldeia_costa1', { id: 'aldeia_costa1', name: 'Valadares', biome: 'costa', token_hash: hashToken(TOKEN) }],
    ['aldeia_serra1', { id: 'aldeia_serra1', name: 'Alto da Serra', biome: 'montanha', token_hash: hashToken(TOKEN2) }],
  ])
  const trocas = new Map<string, any>()
  const run: SqlRunner = async (query, params = []) => {
    const q = query.replace(/\s+/g, ' ')
    if (q.startsWith('CREATE') || q.startsWith('ALTER')) return { rows: [] }
    if (q.includes('JOIN utilizadores')) {
      const v = villages.get(String(params[0]))
      return { rows: v ? [v] : [] }
    }
    if (q.startsWith('SELECT id, name, biome FROM aldeias')) {
      const v = villages.get(String(params[0]))
      return { rows: v ? [{ id: v.id, name: v.name, biome: v.biome }] : [] }
    }
    if (q.includes('COUNT(*)')) {
      let rows = [...trocas.values()]
      if (q.includes('to_village = $2')) {
        rows = rows.filter((t) => t.from_village === params[0] && t.to_village === params[1] && t.status === 'pendente')
      } else if (q.includes("kind = 'migracao'")) {
        rows = rows.filter((t) => t.from_village === params[0] && t.kind === 'migracao' && t.status === 'pendente')
      } else {
        rows = rows.filter((t) => t.from_village === params[0])
      }
      return { rows: [{ n: rows.length }] }
    }
    if (q.startsWith('INSERT INTO trocas')) {
      const [id, from_village, to_village, kind, payload] = params
      trocas.set(String(id), {
        id, from_village, to_village, kind,
        payload: JSON.parse(String(payload)), status: 'pendente',
        created_at: '2026-12-22T15:50:00.000Z',
      })
      return { rows: [] }
    }
    if (q.includes('FROM trocas t')) {
      const mine = q.includes('t.to_village = $1')
      const rows = [...trocas.values()]
        .filter((t) => mine
          ? t.to_village === params[0] && t.status === 'pendente'
          : t.from_village === params[0])
        .map((t) => ({
          ...t,
          from_name: villages.get(t.from_village)?.name,
          from_biome: villages.get(t.from_village)?.biome,
          to_name: villages.get(t.to_village)?.name,
        }))
      return { rows }
    }
    if (q.startsWith('UPDATE trocas')) {
      const [status, id, to] = params
      const t = trocas.get(String(id))
      if (!t || t.to_village !== to || t.status !== 'pendente') return { rows: [] }
      t.status = status
      return { rows: [{ id }] }
    }
    throw new Error(`query inesperada: ${q.slice(0, 80)}`)
  }
  return { run, trocas }
}

describe('phase55 api/trocas', () => {
  beforeEach(() => __resetSchemaForTests())

  it('propor -> caixa de entrada -> só recetora confirma', async () => {
    const { run, trocas } = fakeDb()
    let r = fakeRes()
    await handleTrocas(req({
      method: 'POST',
      body: {
        action: 'propor', villageId: 'aldeia_costa1', token: TOKEN,
        exchange: { kind: 'comercio', toVillageId: 'aldeia_serra1', good: 'peixe', quantity: 20, price: 120, transport: 'comboio' },
      },
    }), r.res, run)
    expect(r.out.status).toBe(200)
    const exchangeId = r.out.body.exchangeId
    expect(trocas.get(exchangeId)?.status).toBe('pendente')

    // Token errado não propõe.
    r = fakeRes()
    await handleTrocas(req({
      method: 'POST',
      body: {
        action: 'propor', villageId: 'aldeia_costa1', token: TOKEN2,
        exchange: { kind: 'ideia', toVillageId: 'aldeia_serra1', text: 'Uma ideia qualquer da costa.' },
      },
    }), r.res, run)
    expect(r.out.status).toBe(403)

    // Caixa de entrada da recetora.
    r = fakeRes()
    await handleTrocas(req({
      method: 'GET', url: '/api/trocas?villageId=aldeia_serra1',
      headers: {
        origin: 'https://village-history.vercel.app', host: 'village-history.vercel.app',
        'x-village-token': TOKEN2,
      },
    }), r.res, run)
    expect(r.out.status).toBe(200)
    expect(r.out.body.incoming).toHaveLength(1)
    expect(r.out.body.incoming[0].good).toBe('peixe')
    expect(r.out.body.incoming[0].fromVillageName).toBe('Valadares')

    // Remetente não pode confirmar a própria troca.
    r = fakeRes()
    await handleTrocas(req({
      method: 'POST',
      body: { action: 'confirmar', villageId: 'aldeia_costa1', token: TOKEN, exchangeId },
    }), r.res, run)
    expect(r.out.status).toBe(404)

    // Recetora confirma.
    r = fakeRes()
    await handleTrocas(req({
      method: 'POST',
      body: { action: 'confirmar', villageId: 'aldeia_serra1', token: TOKEN2, exchangeId },
    }), r.res, run)
    expect(r.out.status).toBe(200)
    expect(trocas.get(exchangeId)?.status).toBe('entregue')
  })

  it('sem DB configurada devolve configured:false (fallback procedural)', async () => {
    const r = fakeRes()
    await handleTrocas(req({ method: 'GET', url: '/api/trocas?villageId=aldeia_costa1' }), r.res, null)
    expect(r.out.body.configured).toBe(false)
    expect(r.out.body.incoming).toEqual([])
  })
})
