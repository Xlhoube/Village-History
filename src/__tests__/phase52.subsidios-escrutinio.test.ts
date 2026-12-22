import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { resolveDecision, stepDecisions } from '../engine/decisions'
import { bestBuyerCandidate, closeAndListForSale, publicOpinionOnSubsidy, subsidyEligibility } from '../engine/subsidy'
import { ensureGovernment } from '../engine/government'

function worldWithStrugglingBakery(seed = 52) {
  const w = createInitialWorld({}, seed, new Date('2026-12-22T08:00:00'))
  for (const h of w.locations.filter((l) => l.type === 'casa')) h.capacity = 20
  w.services.forEach((s) => { s.cash = 999; s.insolvencyDays = 0 })
  const padaria = w.services.find((s) => s.type === 'padaria')!
  padaria.cash = 20
  return { w, padaria }
}

describe('Subsídios com escrutínio público e venda de serviços', () => {
  it('consulta pública traz apoio/oposição com razões e o pedido mostra-a', () => {
    const { w, padaria } = worldWithStrugglingBakery()
    padaria.serviceFee = 99 // preços absurdos -> oposição
    padaria.recentDays = [{ revenue: 5, expenses: 60, customers: 1 }]
    const opinion = publicOpinionOnSubsidy(w, padaria)
    expect(opinion.oppose).toBeGreaterThan(0)
    expect(opinion.reasons.some((r) => r.stance === 'opoe-se' && /preços|clientes/.test(r.text))).toBe(true)
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('subsidio_servico')
    expect(w.pendingDecision?.publicOpinion?.oppose).toBe(opinion.oppose)
  })

  it('recusar com oposição maioritária encerra e põe à venda; melhor candidato compra e reabre', () => {
    const { w, padaria } = worldWithStrugglingBakery(53)
    padaria.serviceFee = 99
    padaria.recentDays = [{ revenue: 5, expenses: 60, customers: 1 }]
    const owner = w.residents.find((r) => r.id === padaria.ownerId)!
    owner.skillLevel = 20
    // Candidato forte, sem negócio, com meios e formação em comércio
    const buyer = w.residents.find((r) => r.alive && r.age >= 22 && r.age <= 50 && r.id !== owner.id && !w.services.some((s) => s.ownerId === r.id))!
    buyer.workplaceServiceId = null
    buyer.age = 57 // comprador experiente; não dispara pedido de novo serviço (<=55)
    buyer.money = 3000
    buyer.skillLevel = 90
    buyer.personality.conscienciosidade = 95
    buyer.education = { stage: 'concluido', progress: 100, completedAreas: ['comercio'] }

    stepDecisions(w, true)
    expect(w.pendingDecision?.publicOpinion!.oppose).toBeGreaterThan(w.pendingDecision!.publicOpinion!.support)
    expect(resolveDecision(w, false).ok).toBe(true)
    expect(padaria.permanentlyClosed).toBe(true)
    expect(padaria.forSale?.price).toBeGreaterThan(0)
    expect(padaria.ownerId).toBeNull()

    const cand = bestBuyerCandidate(w, padaria)
    expect(cand?.buyer.id).toBe(buyer.id)
    w.lastDecisionTick = -9999
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('compra_servico')
    const budgetBefore = ensureGovernment(w).budget
    expect(resolveDecision(w, true).ok).toBe(true)
    expect(padaria.permanentlyClosed).toBe(false)
    expect(padaria.ownerId).toBe(buyer.id)
    expect(buyer.workplaceServiceId).toBe(padaria.id)
    expect(ensureGovernment(w).budget).toBeGreaterThan(budgetBefore)
  })

  it('limite/cooldown: aprovado não volta a pedir já; esgotado o limite encerra e vende', () => {
    const { w, padaria } = worldWithStrugglingBakery(54)
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('subsidio_servico')
    expect(resolveDecision(w, true).ok).toBe(true)
    expect(subsidyEligibility(w, padaria).eligible).toBe(false) // cooldown 60 dias
    // Segundo subsídio aprovado no passado + caixa outra vez a zero -> venda
    padaria.subsidyHistory = [
      { tick: w.clock.totalTicks - 24 * 100, outcome: 'aprovado', amount: 250 },
      { tick: w.clock.totalTicks - 24 * 61, outcome: 'aprovado', amount: 250 },
    ]
    padaria.cash = 0
    padaria.insolvencyDays = 3
    expect(subsidyEligibility(w, padaria).eligible).toBe(false)
    w.lastDecisionTick = -9999
    stepDecisions(w, true)
    expect(padaria.forSale).toBeTruthy()
    expect(w.diary.some((d) => d.title.includes('à venda'))).toBe(true)
  })

  it('closeAndListForSale liberta dono/funcionários sem apagar o serviço', () => {
    const { w, padaria } = worldWithStrugglingBakery(55)
    closeAndListForSale(w, padaria, 'Teste.')
    expect(w.services.some((s) => s.id === padaria.id)).toBe(true)
    expect(w.residents.some((r) => r.workplaceServiceId === padaria.id)).toBe(false)
  })
})
