import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { openNextBusiness } from '../engine/evolution'
import { ensureGovernment, stepPublicServicesEconomy, UTILITY_DAILY_TARIFF, UTILITY_BUILDING_DAILY_TARIFF, PUBLIC_DAILY_FUNDING } from '../engine/government'
import { stepEconomy } from '../engine/economy'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }

describe('água/luz cobradas; saúde/educação grátis via impostos', () => {
  it('fatura diária por casa entra na caixa de quem gere a rede', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
    openNextBusiness(s, s.residents[0], 'srv_agua')
    openNextBusiness(s, s.residents[1], 'srv_luz')
    openNextBusiness(s, s.residents[2], 'srv_saude')
    openNextBusiness(s, s.residents[3], 'srv_escola')
    for (const r of s.residents) r.money = 1000
    const gov = ensureGovernment(s)
    gov.budget = 2000
    gov.lastPublicServicesMonthKey = '2000-1'
    const agua = s.services.find((x) => x.id === 'srv_agua')!
    const luz = s.services.find((x) => x.id === 'srv_luz')!
    const saude = s.services.find((x) => x.id === 'srv_saude')!
    const escola = s.services.find((x) => x.id === 'srv_escola')!
    const before = { agua: agua.cash, luz: luz.cash, saude: saude.cash, escola: escola.cash }
    const moneyBefore = s.residents.reduce((a, r) => a + r.money, 0)

    const report = stepPublicServicesEconomy(s)!
    expect(report.households).toBe(2)
    // Casas + edifícios que consomem (luz/saúde/escola pagam água;
    // água/saúde/escola pagam luz), tarifa de edifício da caixa de cada um.
    expect(report.waterFromBuildings).toBeCloseTo(3 * UTILITY_BUILDING_DAILY_TARIFF.agua, 2)
    expect(report.powerFromBuildings).toBeCloseTo(3 * UTILITY_BUILDING_DAILY_TARIFF.luz, 2)
    expect(report.waterBilled).toBeCloseTo(2 * UTILITY_DAILY_TARIFF.agua + report.waterFromBuildings, 2)
    expect(report.powerBilled).toBeCloseTo(2 * UTILITY_DAILY_TARIFF.luz + report.powerFromBuildings, 2)
    expect(agua.cash - before.agua).toBeCloseTo(report.waterBilled - UTILITY_BUILDING_DAILY_TARIFF.luz, 2)
    expect(luz.cash - before.luz).toBeCloseTo(report.powerBilled - UTILITY_BUILDING_DAILY_TARIFF.agua, 2)
    expect(moneyBefore - s.residents.reduce((a, r) => a + r.money, 0))
      .toBeCloseTo(2 * UTILITY_DAILY_TARIFF.agua + 2 * UTILITY_DAILY_TARIFF.luz, 2)
    // Saúde/educação: grátis para habitantes, pagas pela Junta (impostos)
    expect(saude.serviceFee).toBe(0)
    expect(escola.serviceFee).toBe(0)
    expect(report.healthFunded).toBe(PUBLIC_DAILY_FUNDING.srv_saude)
    expect(report.educationFunded).toBe(PUBLIC_DAILY_FUNDING.srv_escola)
    // Financiamento menos as faturas de água/luz do próprio edifício.
    expect(saude.cash - before.saude).toBeCloseTo(report.healthFunded - UTILITY_BUILDING_DAILY_TARIFF.agua - UTILITY_BUILDING_DAILY_TARIFF.luz, 2)
    expect(escola.cash - before.escola).toBeCloseTo(report.educationFunded - UTILITY_BUILDING_DAILY_TARIFF.agua - UTILITY_BUILDING_DAILY_TARIFF.luz, 2)
    expect(gov.budget).toBe(2000 - report.healthFunded - report.educationFunded)
    const labels = (gov.ledger ?? []).map((l) => l.label)
    expect(labels).toContain('Saúde gratuita diária (impostos)')
    expect(labels).toContain('Educação gratuita diária (impostos)')
    // Uma vez por dia
    expect(stepPublicServicesEconomy(s)).toBeNull()
  })

  it('consulta no Posto de Saúde não cobra ao habitante', () => {
    const s = createInitialWorld({}, 7, new Date(2026, 5, 1, 10))
    const saude = s.services.find((x) => x.id === 'srv_saude')!
    expect(saude.serviceFee).toBe(0)
    const patient = s.residents.find((r) => r.id !== saude.ownerId && !saude.employeeIds.includes(r.id))!
    patient.money = 500
    patient.isSick = true
    patient.sicknessSeverity = 2
    patient.sicknessTicksLeft = 30
    patient.locationId = 'centro_saude'
    patient.statusIcon = 'sick'
    stepEconomy(s, false)
    expect(patient.money).toBe(500)
  })

  it('Governo explica quem paga o quê, sem perder preocupações', () => {
    const src = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(src).toContain('Água e luz: pagas por casa')
    expect(src).toContain('Saúde e educação: grátis')
    expect(src).toContain('Sai da conta corrente da Junta (impostos)')
    expect(src).toContain('Preocupações dos habitantes')
  })
})
