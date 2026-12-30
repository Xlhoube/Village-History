import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import {
  canJuntaAffordInvestment,
  getFinanceHealthReport,
  JUNTA_SAFETY_RESERVE,
} from '../engine/financeEngine'

describe('Motor Económico e Fiscal', () => {
  it('calcula saúde financeira, liquidez e valida reserva de segurança da Junta', () => {
    const world = createInitialWorld({ biome: 'costa' })
    if (world.government) world.government.budget = 500

    const report = getFinanceHealthReport(world)
    expect(report.juntaCash).toBe(500)
    expect(report.juntaStatus).toBe('saudavel')
    expect(report.canApproveNonEssential).toBe(true)
    expect(report.totalMoneySupply).toBeGreaterThan(0)
    expect(report.healthScore).toBeGreaterThanOrEqual(0)
    expect(report.healthScore).toBeLessThanOrEqual(100)

    // Investimento não essencial que viola a reserva de 250€ é bloqueado
    const blocked = canJuntaAffordInvestment(world, 300, false)
    expect(blocked.ok).toBe(false)
    expect(blocked.reason).toContain(`${JUNTA_SAFETY_RESERVE}€`)

    // Investimento essencial dentro do saldo é permitido
    const essentialOk = canJuntaAffordInvestment(world, 300, true)
    expect(essentialOk.ok).toBe(true)
  })

  it('deteta negócios com caixa negativa e cofres críticos', () => {
    const world = createInitialWorld({ biome: 'planicie' })
    if (world.government) world.government.budget = 40
    const biz = world.services.find((s) => !['escola', 'centro_saude', 'igreja', 'agua', 'luz'].includes(s.type))
    if (biz) biz.cash = -50

    const report = getFinanceHealthReport(world)
    expect(report.juntaStatus).toBe('critico')
    expect(report.distressedBusinesses.length).toBeGreaterThan(0)
    expect(report.alerts.some((a) => a.id === 'junta_critical')).toBe(true)
    expect(report.alerts.some((a) => a.id === 'distressed_businesses')).toBe(true)
  })
})
