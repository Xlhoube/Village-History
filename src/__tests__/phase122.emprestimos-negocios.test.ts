import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { resolveDecision, stepDecisions } from '../engine/decisions'
import { ensureGovernment } from '../engine/government'
import { activeLoanFor, createJuntaLoan, isEssentialBusiness, loanMonthlyPayment, stepLoanRepayments } from '../engine/loans'

function worldWithStrugglingBakery(seed = 122) {
  const w = createInitialWorld({}, seed, new Date('2026-12-22T08:00:00'))
  for (const h of w.locations.filter((l) => l.type === 'casa')) h.capacity = 20
  w.services.forEach((s) => { s.cash = 999; s.insolvencyDays = 0 })
  const padaria = w.services.find((s) => s.type === 'padaria')!
  padaria.cash = 20
  return { w, padaria }
}

describe('Empréstimos a negócios, subsídio só para essenciais', () => {
  it('essenciais são a fundo perdido; negócios são empréstimo', () => {
    for (const id of ['srv_agua', 'srv_luz', 'srv_saude', 'srv_escola', 'srv_igreja']) {
      expect(isEssentialBusiness(id)).toBe(true)
    }
    for (const id of ['srv_mercado', 'srv_padaria', 'srv_cafe', 'srv_grafica', 'srv_pensao', 'srv_farmacia']) {
      expect(isEssentialBusiness(id)).toBe(false)
    }
    expect(loanMonthlyPayment(700)).toBe(70)
    expect(loanMonthlyPayment(250)).toBe(25)
  })

  it('negócio em dificuldade pede empréstimo (não subsídio) e aprovar cria dívida', () => {
    const { w, padaria } = worldWithStrugglingBakery()
    stepDecisions(w, true)
    expect(w.pendingDecision?.title).toContain('Empréstimo para')
    expect(w.pendingDecision?.body).toContain('reembolsa')
    expect(w.pendingDecision?.approveLabel).toBe('Aprovar empréstimo')
    const budgetBefore = ensureGovernment(w).budget
    expect(resolveDecision(w, true).ok).toBe(true)
    const loan = activeLoanFor(w, padaria.id)
    expect(loan).toBeTruthy()
    expect(loan!.principal).toBe(250)
    expect(loan!.outstanding).toBe(250)
    expect(loan!.monthlyPayment).toBe(25)
    expect(padaria.cash).toBe(270)
    expect(ensureGovernment(w).budget).toBe(budgetBefore - 250)
    // Com empréstimo por liquidar, não pede outro já.
    padaria.cash = 10
    padaria.subsidyHistory = []
    w.lastDecisionTick = -9999
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).not.toBe('subsidio_servico')
  })

  it('reembolso mensal sai da caixa do negócio e entra na Junta', () => {
    const { w, padaria } = worldWithStrugglingBakery(123)
    padaria.cash = 500
    const loan = createJuntaLoan(w, padaria, 250)
    // Mesmo mês: ainda não cobra.
    expect(stepLoanRepayments(w).paid).toBe(0)
    // Mês seguinte: prestação de 25€.
    w.clock.month += 1
    const budgetBefore = ensureGovernment(w).budget
    const report = stepLoanRepayments(w)
    expect(report.paid).toBe(25)
    expect(loan.outstanding).toBe(225)
    expect(padaria.cash).toBe(475)
    expect(ensureGovernment(w).budget).toBe(budgetBefore + 25)
    expect(ensureGovernment(w).ledger?.some((l) => l.label.includes('Reembolso empréstimo') && l.amount === 25)).toBe(true)
    // Liquidar tudo: caixa chega, dívida a zero.
    loan.outstanding = 25
    w.clock.month += 1
    stepLoanRepayments(w)
    expect(loan.status).toBe('liquidado')
    expect(activeLoanFor(w, padaria.id)).toBeNull()
  })

  it('incumprimento: 3 prestações em falta encerram e põem à venda', () => {
    const { w, padaria } = worldWithStrugglingBakery(124)
    padaria.cash = 30 // abaixo do piso operacional: não paga prestação
    const loan = createJuntaLoan(w, padaria, 250)
    for (let i = 0; i < 3; i++) {
      w.clock.month += 1
      if (w.clock.month > 12) { w.clock.month = 1; w.clock.year += 1 }
      stepDecisions(w, true) // cobra prestação e trata incumprimento
      w.pendingDecision = null
      w.lastDecisionTick = w.clock.totalTicks
    }
    expect(loan.missedPayments).toBe(3)
    expect(loan.status).toBe('incumprimento')
    expect(padaria.permanentlyClosed).toBe(true)
    expect(padaria.forSale).toBeTruthy()
    expect(w.diary.some((d) => d.title.includes('Incumprimento grave'))).toBe(true)
  })

  it('Governo mostra empréstimos por liquidar', async () => {
    const fs = await import('node:fs')
    const modal = fs.readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(modal).toContain('Empréstimos a negócios')
    expect(modal).toContain('deve {eur(l.outstanding)}')
  })
})
