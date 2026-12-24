import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { openNextBusiness } from '../engine/evolution'
import {
  ensureGovernment, stepPublicServicesEconomy, utilityConnections,
  UTILITY_DAILY_TARIFF, UTILITY_BUILDING_DAILY_TARIFF,
} from '../engine/government'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }

describe('água/luz têm clientes: casas e edifícios pagam, sem esperar pelo mês seguinte', () => {
  it('rede que abre a meio do mês fatura logo (não espera pela viragem do mês)', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 15, 9), 'Pinhal Novo', setup)
    openNextBusiness(s, s.residents[0], 'srv_agua')
    openNextBusiness(s, s.residents[1], 'srv_luz')
    for (const r of s.residents) r.money = 1000
    const gov = ensureGovernment(s)
    // Como no save do Silvio: mês da Junta já carimbado, rede sem receita.
    gov.lastPublicServicesMonthKey = `${s.clock.year}-${s.clock.month}`
    const agua = s.services.find((x) => x.id === 'srv_agua')!
    const aguaCash = agua.cash
    const report = stepPublicServicesEconomy(s)!
    expect(report).not.toBeNull()
    expect(report.waterBilled).toBeGreaterThan(0)
    expect(report.powerBilled).toBeGreaterThan(0)
    expect(agua.utilityAccounts?.revenue).toBe(report.waterBilled)
    expect(agua.cash).toBeGreaterThan(aguaCash - UTILITY_BUILDING_DAILY_TARIFF.luz)
    // Segunda vez no mesmo dia: não fatura outra vez.
    expect(stepPublicServicesEconomy(s)).toBeNull()
  })

  it('edifícios que consomem pagam tarifa de edifício da sua caixa', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 15, 9), 'Pinhal Novo', setup)
    openNextBusiness(s, s.residents[0], 'srv_agua')
    openNextBusiness(s, s.residents[1], 'srv_cafe')
    for (const r of s.residents) r.money = 1000
    ensureGovernment(s)
    const cafe = s.services.find((x) => x.id === 'srv_cafe')!
    const cafeCash = cafe.cash
    const report = stepPublicServicesEconomy(s)!
    expect(report.waterFromBuildings).toBe(UTILITY_BUILDING_DAILY_TARIFF.agua)
    expect(report.waterBilled).toBe(report.households * UTILITY_DAILY_TARIFF.agua + UTILITY_BUILDING_DAILY_TARIFF.agua)
    expect(cafe.cash).toBe(cafeCash - UTILITY_BUILDING_DAILY_TARIFF.agua)
  })

  it('save antigo já faturado este mês não é faturado outra vez', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 15, 9), 'Pinhal Novo', setup)
    openNextBusiness(s, s.residents[0], 'srv_agua')
    for (const r of s.residents) r.money = 1000
    ensureGovernment(s)
    const agua = s.services.find((x) => x.id === 'srv_agua')!
    agua.utilityBilledMonthKey = `${s.clock.year}-${s.clock.month}`
    agua.utilityAccounts = { monthKey: `${s.clock.year}-${s.clock.month}`, revenue: 40, expenses: 0 }
    const cash = agua.cash
    expect(stepPublicServicesEconomy(s)).toBeNull()
    expect(agua.cash).toBe(cash)
  })

  it('clientes ligados contam casas e edifícios; ficha mostra-os', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 15, 9), 'Pinhal Novo', setup)
    openNextBusiness(s, s.residents[0], 'srv_agua')
    openNextBusiness(s, s.residents[1], 'srv_cafe')
    const agua = s.services.find((x) => x.id === 'srv_agua')!
    const c = utilityConnections(s, agua)
    expect(c.households).toBe(2)
    expect(c.buildings).toBe(1)
    expect(c.expectedDaily).toBeCloseTo(2 * UTILITY_DAILY_TARIFF.agua + UTILITY_BUILDING_DAILY_TARIFF.agua, 2)
    const inspector = readFileSync('src/components/ServiceInspector.tsx', 'utf8')
    expect(inspector).toContain('Clientes ligados')
    expect(inspector).toContain('Faturas hoje')
    const panel = readFileSync('src/components/ServicesPanel.tsx', 'utf8')
    expect(panel).toContain('Clientes ligados')
    const gov = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(gov).toContain('pagas por casa e por edifício')
  })
})
