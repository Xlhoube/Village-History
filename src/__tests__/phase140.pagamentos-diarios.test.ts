import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { payDailyPayroll, stepEconomy } from '../engine/economy'
import { ensureGovernment, stepGovernmentBudget, stepPublicServicesEconomy } from '../engine/government'
import { openNextBusiness } from '../engine/evolution'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }

describe('pagamentos diários e lacunas financeiras', () => {
  it('salário acumula e paga diariamente; falta de caixa fica em atraso', () => {
    const w = createInitialWorld({}, 140, new Date(2026, 5, 15, 9))
    const svc = w.services.find((s) => s.employeeIds.length > 0)!
    const emp = w.residents.find((r) => r.id === svc.employeeIds[0])!
    svc.cash = 10
    svc.payrollDue = { [emp.id]: 25 }
    const before = emp.money
    expect(payDailyPayroll(w)).toBe(10)
    expect(emp.money).toBe(before + 10)
    expect(svc.payrollDue[emp.id]).toBe(15)
    svc.cash = 100
    expect(payDailyPayroll(w)).toBe(15)
    expect(svc.payrollDue[emp.id]).toBeUndefined()
  })

  it('serviço sem caixa não recebe dinheiro sem pagador; apoio social sai da Junta', () => {
    const w = createInitialWorld({}, 141, new Date(2026, 5, 15, 9))
    const svc = w.services.find((s) => s.type === 'cafe')!
    svc.cash = 30
    const poor = w.residents.find((r) => r.age >= 18 && r.age < 65)!
    poor.money = 10
    const gov = ensureGovernment(w)
    gov.budget = 1000
    stepEconomy(w, true)
    expect(svc.cash).toBeLessThanOrEqual(30)
    expect((gov.ledger ?? []).some((l) => l.label === 'Apoio social diário' && l.amount < 0)).toBe(true)
  })

  it('fatura diária parcial fica em atraso e é cobrada no dia seguinte', () => {
    const s = createInitialWorld({}, 142, new Date(2026, 5, 15, 9), 'Pinhal Novo', setup)
    openNextBusiness(s, s.residents[0], 'srv_agua')
    for (const r of s.residents) r.money = 40
    const first = stepPublicServicesEconomy(s)!
    expect(first.waterBilled).toBe(0)
    expect(first.arrears).toBeGreaterThan(0)
    for (const r of s.residents) r.money = 1000
    s.clock.day += 1
    const second = stepPublicServicesEconomy(s)!
    expect(second.waterBilled).toBeGreaterThan(first.arrears)
    expect(second.arrears).toBe(0)
  })

  it('dotação/subsídio/imposto são diários e não duplicam no mesmo dia', () => {
    const w = createInitialWorld({}, 143, new Date(2026, 5, 15, 9))
    const gov = ensureGovernment(w)
    gov.budget = 1000
    gov.lastGrantDayKey = ''
    expect(stepGovernmentBudget(w)).toBeGreaterThan(0)
    expect(stepGovernmentBudget(w)).toBe(0)
    w.clock.day += 1
    expect(stepGovernmentBudget(w)).toBeGreaterThan(0)
    const labels = (gov.ledger ?? []).map((l) => l.label)
    expect(labels).toContain('Dotação diária')
    expect(labels).toContain('Subsídio legislativo diário do Governo')
  })
})
