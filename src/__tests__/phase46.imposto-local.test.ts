import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { collectLocalTaxes, ensureGovernment, estimateLocalTaxes, isResidentTaxExempt, setTaxRate } from '../engine/government'
import { migrateWorldState } from '../engine/persistence'
import { generateWeeklyNewspaper } from '../engine/summaries'

function nextMonth(w: ReturnType<typeof createInitialWorld>) {
  w.clock.month = w.clock.month === 12 ? 1 : w.clock.month + 1
  if (w.clock.month === 1) w.clock.year += 1
}

describe('Imposto local da Junta', () => {
  it('migração: save antigo ganha taxa 8% sem cobrança retroativa', () => {
    const w = createInitialWorld({}, 31, new Date('2026-12-22T08:00:00'))
    const raw = JSON.parse(JSON.stringify(w))
    delete raw.government.taxRate
    delete raw.government.lastTaxMonthKey
    const m = migrateWorldState(raw)
    expect(m.government?.taxRate).toBe(0.08)
    expect(collectLocalTaxes(m)).toBeNull()
  })

  it('cobrança diária: isentos não pagam, tetos e pisos respeitados, orçamento recebe', () => {
    const w = createInitialWorld({}, 32, new Date('2026-12-22T08:00:00'))
    const gov = ensureGovernment(w)
    const child = w.residents.find((r) => r.age < 18)
    const poor = w.residents.find((r) => r.age >= 18 && r.age < 65)!
    poor.money = 200
    const rich = w.residents.find((r) => r.age >= 18 && r.age < 65 && r.id !== poor.id)!
    rich.money = 10000
    if (child) { child.money = 5000; expect(isResidentTaxExempt(child)).toBe(true) }
    const retired = w.residents.find((r) => r.age >= 65)
    if (retired) { retired.money = 5000; expect(isResidentTaxExempt(retired)).toBe(true) }
    const budgetBefore = gov.budget
    const est = estimateLocalTaxes(w)
    expect(est.total).toBeGreaterThan(0)
    expect(est.exempt).toBeGreaterThan(0)
    nextMonth(w)
    const report = collectLocalTaxes(w)!
    expect(report).toBeTruthy()
    expect(report.total).toBeCloseTo(est.total, 1)
    expect(gov.budget).toBeCloseTo(Math.min(5000, budgetBefore + report.total), 1)
    expect(poor.money).toBe(200)
    if (child) expect(child.money).toBe(5000)
    expect(10000 - rich.money).toBeLessThanOrEqual(2.34)
    for (const r of w.residents) if (r.alive) expect(r.money).toBeGreaterThanOrEqual(0)
    // Segunda cobrança no mesmo mês: nada.
    expect(collectLocalTaxes(w)).toBeNull()
    expect(gov.lastTaxReport?.total).toBe(report.total)
  })

  it('serviços públicos isentos; comércio paga com teto', () => {
    const w = createInitialWorld({}, 33, new Date('2026-12-22T08:00:00'))
    for (const s of w.services) s.cash = 10000
    nextMonth(w)
    const report = collectLocalTaxes(w)!
    for (const s of w.services) {
      if (['escola', 'centro_saude', 'igreja'].includes(s.type)) expect(s.cash).toBe(10000)
      else expect(10000 - s.cash).toBeLessThanOrEqual(3)
    }
    expect(report.serviceTax).toBeGreaterThan(0)
  })

  it('taxa configurável 5–15%: subir custa satisfação, descer ganha', () => {
    const w = createInitialWorld({}, 34, new Date('2026-12-22T08:00:00'))
    const gov = ensureGovernment(w)
    const sat0 = gov.taxSatisfaction!
    setTaxRate(w, 0.15)
    expect(gov.taxRate).toBe(0.15)
    expect(gov.taxSatisfaction!).toBeLessThan(sat0)
    setTaxRate(w, 0.99)
    expect(gov.taxRate).toBe(0.15)
    setTaxRate(w, 0.05)
    expect(gov.taxRate).toBe(0.05)
    setTaxRate(w, 0.01)
    expect(gov.taxRate).toBe(0.05)
  })

  it('orçamento no teto cobra só o que cabe', () => {
    const w = createInitialWorld({}, 35, new Date('2026-12-22T08:00:00'))
    const gov = ensureGovernment(w)
    gov.budget = 4990
    nextMonth(w)
    const report = collectLocalTaxes(w)!
    expect(report.total).toBeLessThanOrEqual(10.01)
    expect(gov.budget).toBeLessThanOrEqual(5000)
  })

  it('simulação de 3 meses cobra imposto, regista no diário e no jornal, sem empobrecer', () => {
    const w = createInitialWorld({}, 36, new Date('2026-12-22T08:00:00'))
    const wealthBefore = w.residents.filter((r) => r.alive).reduce((a, r) => a + r.money, 0)
    stepTicks(w, 24 * 95)
    const gov = ensureGovernment(w)
    expect(gov.totalTaxCollected!).toBeGreaterThan(0)
    expect(w.diary.some((d) => d.title.includes('Imposto local diário cobrado'))).toBe(true)
    const paper = generateWeeklyNewspaper(w)
    expect(paper.economyNote).toContain('Imposto local')
    const living = w.residents.filter((r) => r.alive && !r.emigrated)
    expect(living.length).toBeGreaterThan(5)
    expect(living.every((r) => r.money >= 0)).toBe(true)
    // A aldeia não colapsa: riqueza total mantém-se na mesma ordem de grandeza.
    const wealthAfter = living.reduce((a, r) => a + r.money, 0)
    expect(wealthAfter).toBeGreaterThan(wealthBefore * 0.3)
  })
})
