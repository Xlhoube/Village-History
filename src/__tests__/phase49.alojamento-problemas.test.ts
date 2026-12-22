import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { spawnVisitor } from '../engine/visitors'
import { lodgingCapacity, lodgingOccupied, stepLodgingNight } from '../engine/lodging'
import { detectVillageProblems, stepVillageProblems } from '../engine/problems'
import { resolveDecision, stepDecisions } from '../engine/decisions'
import { ensureGovernment } from '../engine/government'

describe('Alojamento de visitantes + deteção sistémica de problemas', () => {
  it('turista sem pensão fica sem cama, reclama e encurta a estadia', () => {
    const w = createInitialWorld({}, 49)
    expect(lodgingCapacity(w)).toBe(0)
    const v = spawnVisitor(w, 'comboio', 'turista')!
    expect(v.lodgingStatus).toBe('sem_cama')
    expect(v.departureTick - w.clock.totalTicks).toBeLessThanOrEqual(48)
    expect(w.diary.some((d) => d.title.includes('ficou sem alojamento'))).toBe(true)
    expect(w.wallPosts?.some((p) => p.text.includes('onde é que um visitante dorme'))).toBe(true)
    expect(w.lodgingStats?.unmetVisitors).toBeGreaterThan(0)
  })

  it('parente dorme em casa do anfitrião, sem pagar', () => {
    const w = createInitialWorld({}, 50)
    const v = spawnVisitor(w, 'barco', 'parente')!
    expect(v.lodgingStatus).toBe('anfitriao')
    expect(v.lodgingPaid ?? 0).toBe(0)
  })

  it('problema de alojamento é detetado e gera pedido ao Governo; aprovar constrói a pensão', () => {
    const w = createInitialWorld({}, 51)
    spawnVisitor(w, 'comboio', 'turista')
    const problems = stepVillageProblems(w, true)
    expect(problems.some((p) => p.kind === 'alojamento' && p.severity >= 2)).toBe(true)
    expect(w.diary.some((d) => d.title.startsWith('Problema detetado'))).toBe(true)
    const budget = ensureGovernment(w).budget
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('alojamento')
    expect(resolveDecision(w, true).ok).toBe(true)
    expect(ensureGovernment(w).budget).toBe(budget - 800)
    const pensao = w.services.find((s) => s.id === 'srv_pensao')
    expect(pensao?.lodgingRooms).toBe(6)
    // Quem estava sem cama ganhou quarto
    expect(w.visitors.every((v) => v.lodgingStatus !== 'sem_cama')).toBe(true)
    expect(lodgingOccupied(w)).toBeGreaterThan(0)
  })

  it('hospedado paga dormida à pensão; quartos limitados deixam o seguinte sem cama', () => {
    const w = createInitialWorld({}, 52)
    spawnVisitor(w, 'comboio', 'turista')
    stepVillageProblems(w, true)
    stepDecisions(w, true)
    resolveDecision(w, true)
    const pensao = w.services.find((s) => s.id === 'srv_pensao')!
    pensao.lodgingRooms = 1 // lotação mínima para testar o limite
    const v2 = spawnVisitor(w, 'barco', 'turista')!
    expect(v2.lodgingStatus).toBe('sem_cama')
    const hospedado = w.visitors.find((v) => v.lodgingStatus === 'hospedado')!
    const cashBefore = pensao.cash
    const moneyBefore = hospedado.money
    w.clock.hour = 22
    stepLodgingNight(w)
    expect(hospedado.lodgingPaid).toBeGreaterThan(0)
    expect(hospedado.money).toBeLessThan(moneyBefore)
    expect(pensao.cash).toBeGreaterThan(cashBefore)
    expect(w.lodgingStats?.unmetNights).toBeGreaterThan(0)
  })

  it('ampliar alojamento existente custa menos e soma quartos', () => {
    const w = createInitialWorld({}, 53)
    spawnVisitor(w, 'comboio', 'turista')
    stepVillageProblems(w, true); stepDecisions(w, true); resolveDecision(w, true)
    const pensao = w.services.find((s) => s.id === 'srv_pensao')!
    pensao.lodgingRooms = 1
    spawnVisitor(w, 'barco', 'turista') // sem cama outra vez
    w.lastDecisionTick = -9999
    ensureGovernment(w).budget += 1000
    stepVillageProblems(w, true)
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('alojamento')
    expect(w.pendingDecision?.budgetCost).toBe(450)
    expect(resolveDecision(w, true).ok).toBe(true)
    expect(pensao.lodgingRooms).toBe(5)
  })

  it('monitor deteta outras pressões: desemprego, envelhecimento, vagas, habitação', () => {
    const w = createInitialWorld({}, 54)
    // Desemprego: tirar empregos aos adultos
    for (const r of w.residents) if (r.age >= 18 && r.age < 65) r.workplaceServiceId = null
    // Envelhecimento: metade idosos
    w.residents.forEach((r, i) => { if (i % 3 === 0) r.age = 72 })
    // Vaga: serviço sem dono
    const svc = w.services.find((s) => s.type === 'cafe')!
    svc.ownerId = null
    // Habitação cheia
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
    }
    const kinds = detectVillageProblems(w).map((p) => p.kind)
    expect(kinds).toContain('desemprego')
    expect(kinds).toContain('envelhecimento')
    expect(kinds).toContain('vagas_profissionais')
    expect(kinds).toContain('habitacao')
  })

  it('simulação longa não rebenta e problemas ficam registados no estado', () => {
    const w = createInitialWorld({ visitorFrequency: 'frequente' }, 55)
    stepTicks(w, 24 * 30)
    expect(Array.isArray(w.villageProblems)).toBe(true)
    for (const v of w.visitors) expect(v.lodgingStatus).toBeDefined()
  })
})
