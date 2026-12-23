import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'
import {
  EARLY_CHOICES, earlyObjectiveView, ensureEarlyGame, nextEarlyChoiceCard,
} from '../engine/earlyGame'
import {
  ensureGovernment, legislativeSubsidyMonthly, stepGovernmentBudget,
  LEGISLATIVE_OBJECTIVE_BONUS, LEGISLATIVE_SUBSIDY_FOUNDING_GRANT,
} from '../engine/government'
import { mapGrowth } from '../world/renderer/growth'
import type { Service } from '../types/simulation'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)

describe('arranque guiado + subsídio legislativo', () => {
  it('fundação nasce com objetivo de 7 dias e subsídio de instalação registado', () => {
    const s = founding()
    const gov = ensureGovernment(s)
    expect(gov.budget).toBe(2400)
    expect(gov.legislativeSubsidy?.foundingGrant).toBe(LEGISLATIVE_SUBSIDY_FOUNDING_GRANT)
    expect(gov.legislativeSubsidy?.totalReceived).toBe(LEGISLATIVE_SUBSIDY_FOUNDING_GRANT)
    expect((gov.ledger ?? []).some(
      (l) => l.label.includes('Subsídio legislativo de instalação') && l.amount === 900,
    )).toBe(true)
    const view = earlyObjectiveView(s)
    expect(view?.active).toBe(true)
    expect(view?.done).toBe(0)
    expect(view?.total).toBe(3)
    expect(view?.daysLeft).toBe(7)
    expect(view?.missing).toEqual(['água', 'luz', 'saúde'])
    expect(view?.nextStep).toContain('Rede de Água')
  })

  it('água+luz+saúde em dias seguidos cumprem o objetivo e pagam o prémio uma vez', () => {
    const s = founding()
    for (let tick = 0; tick < 24 * 7 && earlyObjectiveView(s)?.done !== 3; tick++) {
      stepTicks(s, 1)
      if (s.pendingDecision) resolveDecision(s, true)
    }
    const view = earlyObjectiveView(s)
    expect(view?.completed).toBe(true)
    expect(view?.onTime).toBe(true)
    expect(view?.bonusPaid).toBe(true)
    const gov = ensureGovernment(s)
    // 2.400 − 3×400 essenciais + 300 prémio legislativo, mais os
    // outros movimentos do livro (ex.: exportações entre aldeias).
    const otherMovements = (gov.ledger ?? [])
      .filter((l) => !l.label.includes('instalação')
        && !l.label.includes('prémio serviços mínimos')
        && !l.label.startsWith('Construir '))
      .reduce((a, l) => a + l.amount, 0)
    expect(gov.budget).toBe(2400 - 1200 + LEGISLATIVE_OBJECTIVE_BONUS + otherMovements)
    expect(gov.legislativeSubsidy?.objectiveBonus).toBe(LEGISLATIVE_OBJECTIVE_BONUS)
    expect((gov.ledger ?? []).filter((l) => l.label.includes('prémio serviços mínimos'))).toHaveLength(1)
    expect(s.diary.some((d) => d.title.includes('Objetivo cumprido'))).toBe(true)
    // Não paga segunda vez
    stepTicks(s, 24)
    expect((ensureGovernment(s).ledger ?? []).filter(
      (l) => l.label.includes('prémio serviços mínimos'),
    )).toHaveLength(1)
  }, 60000)

  it('primeiros dias têm decisão quase todos os dias (construção ou A/B)', () => {
    const s = founding()
    const decisionDays = new Set<number>()
    const kinds = new Set<string>()
    let lastPendingId = ''
    for (let tick = 0; tick < 24 * 10; tick++) {
      stepTicks(s, 1)
      if (s.pendingDecision && s.pendingDecision.id !== lastPendingId) {
        lastPendingId = s.pendingDecision.id
        decisionDays.add(Math.floor(tick / 24))
        kinds.add(s.pendingDecision.kind)
        // Alterna A/B nos eventos iniciais; aprova o resto
        resolveDecision(s, s.pendingDecision.kind !== 'evento_inicial' || decisionDays.size % 2 === 0)
      }
    }
    expect(decisionDays.size).toBeGreaterThanOrEqual(7)
    expect(kinds.has('novo_servico')).toBe(true)
  }, 60000)

  it('evento A/B: opção B também delibera, com efeito e registo (não é recusa)', () => {
    const s = founding()
    const requester = s.residents.find((r) => r.age >= 18)!
    const card = nextEarlyChoiceCard(s, requester)
    expect(card?.kind).toBe('evento_inicial')
    expect(card?.approveLabel).toContain('A —')
    expect(card?.rejectLabel).toContain('B —')
    s.pendingDecision = card
    const budgetBefore = ensureGovernment(s).budget
    const moodBefore = requester.mood
    const result = resolveDecision(s, false) // opção B
    expect(result.ok).toBe(true)
    expect(ensureGovernment(s).budget).toBe(budgetBefore - (card?.rejectBudgetCost ?? 0))
    const req = (ensureGovernment(s).requests ?? []).find((r) => r.id === card?.id)
    expect(req?.status).toBe('aprovado')
    expect(s.diary.some((d) => d.title.includes('opção B'))).toBe(true)
    expect(s.villageProfile?.founding?.earlyChoiceIndex).toBe(1)
    expect(requester.mood).toBeGreaterThan(moodBefore)
    expect(EARLY_CHOICES.length).toBeGreaterThanOrEqual(6)
  })

  it('evento A/B: opção A custa do orçamento e fica no livro de caixa', () => {
    const s = founding()
    const requester = s.residents.find((r) => r.age >= 18)!
    const card = nextEarlyChoiceCard(s, requester)!
    s.pendingDecision = card
    const budgetBefore = ensureGovernment(s).budget
    expect(resolveDecision(s, true).ok).toBe(true)
    expect(ensureGovernment(s).budget).toBe(budgetBefore - (card.budgetCost ?? 0))
    expect((ensureGovernment(s).ledger ?? []).some(
      (l) => l.label.includes('opção A') && l.amount === -(card.budgetCost ?? 0),
    )).toBe(true)
  })

  it('subsídio legislativo mensal entra registado, à parte da dotação', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9))
    const gov = ensureGovernment(s)
    gov.budget = 1000
    gov.lastGrantMonthKey = '2026-5'
    const pop = s.residents.filter((r) => r.alive && !r.emigrated).length
    const totalBefore = gov.legislativeSubsidy?.totalReceived ?? 0
    const entered = stepGovernmentBudget(s)
    const subsidy = legislativeSubsidyMonthly(pop)
    expect(entered).toBeGreaterThan(subsidy)
    expect((gov.ledger ?? []).some(
      (l) => l.label === 'Subsídio legislativo do Governo' && l.amount === subsidy,
    )).toBe(true)
    expect((gov.ledger ?? []).some((l) => l.label === 'Dotação mensal')).toBe(true)
    expect(gov.legislativeSubsidy?.totalReceived).toBe(totalBefore + subsidy)
    // Mesmo mês outra vez: não duplica
    expect(stepGovernmentBudget(s)).toBe(0)
  })

  it('save antigo de fundação ganha objetivo; já completo não tem prémio retroativo', () => {
    const s = founding()
    delete s.villageProfile!.founding!.startedTick
    delete s.villageProfile!.founding!.objectiveDeadlineTick
    ensureEarlyGame(s)
    expect(earlyObjectiveView(s)?.daysLeft).toBe(7)

    const done = founding()
    for (const id of ['srv_agua', 'srv_luz', 'srv_saude']) {
      done.services.push({ id, permanentlyClosed: false } as Service)
    }
    delete done.villageProfile!.founding!.startedTick
    delete done.villageProfile!.founding!.objectiveDeadlineTick
    ensureEarlyGame(done)
    expect(earlyObjectiveView(done)?.completed).toBe(true)
    expect(earlyObjectiveView(done)?.bonusPaid).toBe(true)
    expect(ensureGovernment(done).legislativeSubsidy?.objectiveBonus).toBeUndefined()
  })

  it('recompensa no mapa: fonte só com água, luzes só com eletricidade', () => {
    const s = founding()
    expect(mapGrowth(s).fountain).toBe(false)
    expect(mapGrowth(s).power).toBe(false)
    s.services.push({ id: 'srv_agua', permanentlyClosed: false } as Service)
    expect(mapGrowth(s).fountain).toBe(true)
    expect(mapGrowth(s).power).toBe(false)
    s.services.push({ id: 'srv_luz', permanentlyClosed: false } as Service)
    expect(mapGrowth(s).power).toBe(true)

    const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
    expect(three).toContain('mapGrowth(world).fountain')
    expect(three).toContain('mapGrowth(world).power')
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).toContain('Serviços mínimos em 7 dias')
    expect(app).toContain('progressbar')
    const govModal = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(govModal).toContain('Subsídio legislativo do Governo')
  })
})
