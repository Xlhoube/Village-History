import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { collectLocalTaxes, ensureGovernment, stepGovernmentBudget } from '../engine/government'
import { resolveDecision, stepDecisions } from '../engine/decisions'

describe('Governo Local simples: entradas e saídas', () => {
  it('dotação e imposto entram no livro de caixa', () => {
    const w = createInitialWorld({}, 31, new Date('2026-12-22T08:00:00'))
    const gov = ensureGovernment(w)
    gov.lastGrantMonthKey = '2000-1'
    gov.lastTaxMonthKey = '2000-1'
    gov.budget = 1000
    expect(stepGovernmentBudget(w)).toBeGreaterThan(0)
    collectLocalTaxes(w)
    const labels = (gov.ledger ?? []).map((l) => l.label)
    expect(labels.some((l) => l.includes('Dotação mensal'))).toBe(true)
    expect((gov.ledger ?? []).every((l) => l.amount !== 0)).toBe(true)
    expect((gov.ledger ?? []).filter((l) => l.amount > 0).length).toBeGreaterThanOrEqual(1)
  })

  it('pedido aprovado sai do livro de caixa', () => {
    const w = createInitialWorld({}, 32, new Date('2026-12-22T08:00:00'))
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
    }
    stepDecisions(w, true)
    expect(w.pendingDecision).not.toBeNull()
    const title = w.pendingDecision!.title
    const cost = w.pendingDecision!.budgetCost ?? 0
    expect(resolveDecision(w, true).ok).toBe(true)
    const entry = (ensureGovernment(w).ledger ?? []).find((l) => l.label === title)
    expect(entry?.amount).toBe(-cost)
  })

  it('página simples: saldo, entradas/saídas, sem painéis confusos', () => {
    const src = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(src).toContain('Saldo da Junta')
    expect(src).toContain('Entradas')
    expect(src).toContain('Saídas')
    expect(src).not.toContain('Problemas detetados')
    expect(src).not.toContain('O teu papel')
    expect(src).not.toContain('Deliberações recentes')
    expect(src).not.toContain('Satisfação fiscal')
  })
})
