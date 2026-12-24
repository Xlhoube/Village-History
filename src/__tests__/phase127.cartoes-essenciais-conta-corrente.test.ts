import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { openNextBusiness } from '../engine/evolution'
import {
  ensureGovernment, recordUtilityExpense, serviceDailyAccount,
  stepPublicServicesEconomy, PUBLIC_DAILY_FUNDING, UTILITY_BUILDING_DAILY_TARIFF,
} from '../engine/government'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }

describe('cartões água/luz/saúde claros, com despesas na conta corrente', () => {
  it('saúde: financiamento entra e despesas registam na conta corrente do dia', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 15, 9), 'Pinhal Novo', setup)
    openNextBusiness(s, s.residents[0], 'srv_saude')
    const gov = ensureGovernment(s)
    gov.budget = 5000
    stepPublicServicesEconomy(s)
    const saude = s.services.find((x) => x.id === 'srv_saude')!
    expect(serviceDailyAccount(saude).revenue).toBe(PUBLIC_DAILY_FUNDING.srv_saude)
    // Despesa de exploração (ex.: medicamentos) entra na conta corrente.
    recordUtilityExpense(s, saude, 40)
    const acc = serviceDailyAccount(saude)
    expect(acc.expenses).toBe(40)
    expect(acc.result).toBeCloseTo(PUBLIC_DAILY_FUNDING.srv_saude - 40, 2)
    // E a despesa da Junta está na conta corrente dela (livro de caixa).
    expect((gov.ledger ?? []).some((l) => l.label === 'Saúde gratuita diária (impostos)' && l.amount === -PUBLIC_DAILY_FUNDING.srv_saude)).toBe(true)
  })

  it('edifício essencial que paga água vê a despesa na sua conta corrente', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 15, 9), 'Pinhal Novo', setup)
    openNextBusiness(s, s.residents[0], 'srv_agua')
    openNextBusiness(s, s.residents[1], 'srv_saude')
    for (const r of s.residents) r.money = 1000
    const gov = ensureGovernment(s)
    gov.budget = 5000
    const saude = s.services.find((x) => x.id === 'srv_saude')!
    saude.cash = 1000
    stepPublicServicesEconomy(s)
    // Saúde recebeu financiamento e pagou a fatura de água do edifício.
    const acc = serviceDailyAccount(saude)
    expect(acc.revenue).toBe(PUBLIC_DAILY_FUNDING.srv_saude)
    expect(acc.expenses).toBe(UTILITY_BUILDING_DAILY_TARIFF.agua)
    expect(acc.result).toBe(acc.revenue - acc.expenses)
  })

  it('Governo mostra um cartão curto por serviço com conta corrente; ficha idem', () => {
    const gov = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(gov).toContain('Conta corrente da Junta')
    expect(gov).toContain('Conta corrente — hoje')
    expect(gov).toContain("essentialCard('💧', 'Água'")
    expect(gov).toContain("essentialCard('⚡', 'Luz'")
    expect(gov).toContain("essentialCard('✚', 'Saúde'")
    expect(gov).toContain('Despesas')
    expect(gov).toContain('Resultado')
    // O parágrafo denso antigo saiu.
    expect(gov).not.toContain('os edifícios também consomem e pagam da sua caixa; quem gere')
    const inspector = readFileSync('src/components/ServiceInspector.tsx', 'utf8')
    expect(inspector).toContain('Conta corrente — hoje')
    expect(inspector).toContain('Despesas')
  })
})
