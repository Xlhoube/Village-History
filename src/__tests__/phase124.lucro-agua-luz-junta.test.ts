import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { openNextBusiness } from '../engine/evolution'
import {
  ensureGovernment,
  recordUtilityExpense,
  stepPublicServicesEconomy,
  UTILITY_BUILDING_DAILY_TARIFF,
  UTILITY_PROFIT_SHARE_RATE,
} from '../engine/government'
import { stepEconomy } from '../engine/economy'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }

function villageWithUtilities() {
  const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
  openNextBusiness(s, s.residents[0], 'srv_agua')
  openNextBusiness(s, s.residents[1], 'srv_luz')
  for (const r of s.residents) r.money = 1000
  const gov = ensureGovernment(s)
  gov.budget = 2000
  gov.lastPublicServicesMonthKey = '2000-1'
  return { s, gov }
}

describe('parte da Junta no lucro da água e da luz', () => {
  it('25% do lucro diário (faturas − despesas) reverte para a Junta, no livro de caixa', () => {
    const { s, gov } = villageWithUtilities()
    const agua = s.services.find((x) => x.id === 'srv_agua')!
    const luz = s.services.find((x) => x.id === 'srv_luz')!

    // Mês 1: fatura as casas (2 casas), abre o ciclo de contas.
    const first = stepPublicServicesEconomy(s)!
    expect(first.waterProfitShare).toBeCloseTo(0, 2)
    expect(first.powerProfitShare).toBeCloseTo(0, 2)
    expect(agua.utilityAccounts?.revenue).toBe(first.waterBilled)
    expect(luz.utilityAccounts?.revenue).toBe(first.powerBilled)

    // Despesas de exploração do ciclo.
    recordUtilityExpense(s, agua, 0.1)
    recordUtilityExpense(s, luz, 0.16)
    const aguaCashBefore = agua.cash
    const luzCashBefore = luz.cash
    const budgetBefore = gov.budget

    // Mês 2: fecha o ciclo anterior e fatura o novo mês.
    s.clock.day += 1
    const second = stepPublicServicesEconomy(s)!
    // Despesas do ciclo: exploração + fatura cruzada do edifício
    // (água paga luz, luz paga água) — tudo na conta corrente.
    const waterProfit = Math.round((first.waterBilled - 0.1 - UTILITY_BUILDING_DAILY_TARIFF.luz) * 100) / 100
    const powerProfit = Math.round((first.powerBilled - 0.16 - UTILITY_BUILDING_DAILY_TARIFF.agua) * 100) / 100
    expect(second.waterProfit).toBeCloseTo(waterProfit, 2)
    expect(second.powerProfit).toBeCloseTo(powerProfit, 2)
    expect(second.waterProfitShare).toBeCloseTo(Math.round(waterProfit * UTILITY_PROFIT_SHARE_RATE * 100) / 100, 2)
    expect(second.powerProfitShare).toBeCloseTo(Math.round(powerProfit * UTILITY_PROFIT_SHARE_RATE * 100) / 100, 2)
    // Sai da caixa de cada rede, entra no orçamento da Junta.
    // A caixa da água também paga a fatura de luz do seu edifício (e vice-versa).
    expect(agua.cash).toBeCloseTo(Math.round((aguaCashBefore - second.waterProfitShare + second.waterBilled - UTILITY_BUILDING_DAILY_TARIFF.luz) * 100) / 100, 2)
    expect(luz.cash).toBeCloseTo(Math.round((luzCashBefore - second.powerProfitShare + second.powerBilled - UTILITY_BUILDING_DAILY_TARIFF.agua) * 100) / 100, 2)
    expect(gov.budget).toBe(Math.round((budgetBefore + second.waterProfitShare + second.powerProfitShare) * 100) / 100)
    const labels = (gov.ledger ?? []).map((l) => l.label)
    expect(labels).toContain('Parte da Junta no lucro diário da água (25%)')
    expect(labels).toContain('Parte da Junta no lucro diário da luz (25%)')
    const entries = (gov.ledger ?? []).filter((l) => l.label.startsWith('Parte da Junta'))
    expect(entries.every((l) => l.amount > 0)).toBe(true)
    // Novo ciclo aberto com a receita nova; a fatura de luz do edifício
    // já é despesa deste ciclo.
    expect(agua.utilityAccounts?.revenue).toBe(second.waterBilled)
    expect(agua.utilityAccounts?.expenses).toBe(UTILITY_BUILDING_DAILY_TARIFF.luz)
    expect(agua.utilityAccounts?.lastProfit).toBe(waterProfit)
    expect(agua.utilityAccounts?.lastShare).toBe(second.waterProfitShare)
  })

  it('sem lucro não há transferência: prejuízo não paga à Junta', () => {
    const { s, gov } = villageWithUtilities()
    const agua = s.services.find((x) => x.id === 'srv_agua')!
    stepPublicServicesEconomy(s)
    recordUtilityExpense(s, agua, 9999)
    const budgetBefore = gov.budget
    s.clock.day += 1
    const report = stepPublicServicesEconomy(s)!
    expect(report.waterProfit).toBeLessThan(0)
    expect(report.waterProfitShare).toBeCloseTo(0, 2)
    expect((gov.ledger ?? []).some((l) => l.label.includes('lucro da água'))).toBe(false)
    expect(gov.budget).toBeGreaterThanOrEqual(budgetBefore)
  })

  it('despesas reais da economia (custos fixos) entram nas contas da rede', () => {
    const { s } = villageWithUtilities()
    const agua = s.services.find((x) => x.id === 'srv_agua')!
    stepPublicServicesEconomy(s)
    // Já tem a fatura de luz do seu edifício como despesa do mês.
    expect(agua.utilityAccounts?.expenses).toBe(UTILITY_BUILDING_DAILY_TARIFF.luz)
    stepEconomy(s, true)
    expect(agua.utilityAccounts?.expenses).toBeGreaterThan(UTILITY_BUILDING_DAILY_TARIFF.luz)
  })

  it('Governo explica a percentagem do lucro', () => {
    const src = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(src).toContain('do lucro diário reverte para a Junta')
    expect(src).toContain('reverte para a Junta')
  })
})
