import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision, stepDecisions } from '../engine/decisions'
import { ensureGovernment, juntaPresident } from '../engine/government'
import { migrateWorldState } from '../engine/persistence'

describe('Governo Local substitui Mão do Destino', () => {
  it('migração: pontos antigos viram orçamento e há presidente', () => {
    const w = createInitialWorld({}, 21, new Date('2026-12-22T08:00:00'))
    const raw = JSON.parse(JSON.stringify(w))
    delete raw.government
    raw.destiny.points = 3
    const m = migrateWorldState(raw)
    expect(m.government?.budget).toBe(600 + 3 * 250)
    expect(juntaPresident(m)?.name).toBeTruthy()
  })

  it('pedido de nova casa aprovado constrói casa e gasta orçamento', () => {
    const w = createInitialWorld({}, 22, new Date('2026-12-22T08:00:00'))
    // Pressão habitacional: encher as casas
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
    }
    const housesBefore = w.locations.filter((l) => l.type === 'casa').length
    const budget = ensureGovernment(w).budget
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('nova_casa')
    expect(resolveDecision(w, true).ok).toBe(true)
    expect(w.locations.filter((l) => l.type === 'casa').length).toBe(housesBefore + 1)
    expect(ensureGovernment(w).budget).toBe(budget - 900)
    expect(w.wallPosts?.some((p) => p.text.includes('Junta aprovou'))).toBe(true)
  })

  it('pedido de novo serviço aprovado abre empresa', () => {
    const w = createInitialWorld({}, 23, new Date('2026-12-22T08:00:00'))
    // População >= 16 e fundador sem emprego com dinheiro; sem pressão de casas
    while (w.residents.filter((r) => r.alive).length < 16) {
      const clone = JSON.parse(JSON.stringify(w.residents[0]))
      clone.id = `extra_${w.residents.length}`
      clone.name = `Extra ${w.residents.length}`
      clone.firstName = 'Extra'
      w.residents.push(clone)
    }
    for (const h of w.locations.filter((l) => l.type === 'casa')) h.capacity = 20
    const founder = w.residents.find((r) => r.age >= 22 && r.age <= 55 && !r.isClergy && !w.services.some((sv) => sv.ownerId === r.id))!
    founder.workplaceServiceId = null
    founder.money = 900
    w.services.forEach((s) => { s.cash = 999; s.insolvencyDays = 0 })
    const servicesBefore = w.services.length
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('novo_servico')
    expect(resolveDecision(w, true).ok).toBe(true)
    expect(w.services.length).toBe(servicesBefore + 1)
  })

  it('pedido expira sem resposta e fica registado', () => {
    const w = createInitialWorld({}, 24, new Date('2026-12-22T08:00:00'))
    w.services[0].cash = 10
    stepDecisions(w, true)
    expect(w.pendingDecision).not.toBeNull()
    w.clock.totalTicks += 24 * 6
    stepDecisions(w, true)
    expect(ensureGovernment(w).totalExpired).toBe(1)
    expect(w.diary.some((d) => d.category === 'governo' && d.title.includes('a aguardar'))).toBe(true)
  })

  it('simulação longa gera pedidos e dotação mensal sem partir', () => {
    const w = createInitialWorld({}, 25, new Date('2026-12-22T08:00:00'))
    stepTicks(w, 24 * 40)
    expect(w.government).toBeTruthy()
    expect(w.government!.budget).toBeGreaterThanOrEqual(0)
    expect(w.diary.some((d) => d.category === 'governo')).toBe(true)
  })
})
