import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import {
  evaluateProposalWithJuntaEngine,
  getJuntaStrategicPlan,
} from '../engine/juntaEngine'
import type { DecisionCard } from '../types/simulation'

describe('Motor da Junta (Orquestrador Estratégico)', () => {
  it('gera plano estratégico consolidado com pontuação e prioridades', () => {
    const world = createInitialWorld({ biome: 'planicie' })
    const plan = getJuntaStrategicPlan(world)

    expect(plan.overallScore).toBeGreaterThanOrEqual(0)
    expect(plan.overallScore).toBeLessThanOrEqual(100)
    expect(plan.topPriorities.length).toBeGreaterThan(0)
    expect(plan.recommendedServiceId).toBe('srv_quinta')
  })

  it('recusa investimento não essencial que viole a reserva de segurança de 250€', () => {
    const world = createInitialWorld({ biome: 'costa' })
    if (world.government) world.government.budget = 300

    const card = {
      id: 'test_festa',
      kind: 'festa',
      title: 'Festa da Aldeia',
      body: 'Festa opcional',
      budgetCost: 150,
      expiresTick: 48,
      approveLabel: 'Aprovar',
      rejectLabel: 'Recusar',
    } as DecisionCard

    const res = evaluateProposalWithJuntaEngine(world, card)
    expect(res.recommendation).toBe('recusar')
    expect(res.reason).toContain('250€')
  })

  it('aprova automaticamente negócio que resolve o principal gargalo produtivo', () => {
    const world = createInitialWorld({ biome: 'planicie' })
    if (world.government) world.government.budget = 800

    const card = {
      id: 'test_quinta',
      kind: 'novo_servico',
      businessId: 'srv_quinta',
      title: 'Abrir Quinta Agrícola',
      body: 'Produção de cereais e vegetais',
      budgetCost: 200,
      expiresTick: 48,
      approveLabel: 'Aprovar',
      rejectLabel: 'Recusar',
    } as DecisionCard

    const res = evaluateProposalWithJuntaEngine(world, card)
    expect(res.recommendation).toBe('aprovar')
    expect(res.reason).toContain('gargalo produtivo')
  })
})
