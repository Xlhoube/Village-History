// Empréstimos da Junta a negócios — já não há subsídio a fundo perdido
// para construir ou salvar um negócio. A Junta empresta, o negócio
// reembolsa diariamente da sua caixa, sem juros. Serviços essenciais
// (água, luz, saúde, educação/escola, igreja) continuam a fundo
// perdido: são pagos pelos impostos, não são negócios.
// Incumprimento: prestação em falta fica registada e avisada; com 3
// prestações em falta o empréstimo entra em incumprimento grave e o
// negócio encerra e é posto à venda (a dívida abate na venda).
import type { JuntaLoan, Service, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { ensureGovernment, recordLedger, BUDGET_CAP } from './government'
import { eur } from '../format'
import { shiftMood } from '../agents/personality'

/** Negócios que NÃO são empréstimo: serviços essenciais a fundo perdido. */
export const ESSENTIAL_BUSINESS_IDS = new Set(['srv_agua', 'srv_luz', 'srv_saude', 'srv_escola', 'srv_igreja'])

export function isEssentialBusiness(businessId?: string | null): boolean {
  return !!businessId && ESSENTIAL_BUSINESS_IDS.has(businessId)
}

/** Prazo normal: 14 prestações mensais, sem juros (alivia a caixa nos primeiros meses). */
export const LOAN_MONTHS = 14
export const LOAN_DAYS = LOAN_MONTHS * 30
/** Dias em falta até incumprimento grave (encerra e vende): 4 meses. */
export const LOAN_MAX_MISSED = 120
/** Caixa mínima que o negócio guarda para operar ao pagar a prestação. */
const LOAN_CASH_FLOOR = 60

const round2 = (n: number) => Math.round(n * 100) / 100
const monthKey = (state: WorldState) => `${state.clock.year}-${state.clock.month}`
const dayKey = (state: WorldState) => `${state.clock.year}-${state.clock.month}-${state.clock.day}`

export function loanMonthlyPayment(principal: number): number {
  return Math.ceil(principal / LOAN_MONTHS)
}
export function loanDailyPayment(principal: number): number {
  return Math.ceil((principal / LOAN_DAYS) * 100) / 100
}

export function loanTermsText(principal: number): string {
  return `empréstimo de ${eur(principal)} da Junta, sem juros, reembolsável em ${LOAN_DAYS} prestações diárias de ${eur(loanDailyPayment(principal))} pagas da caixa do negócio`
}

export function activeLoanFor(state: WorldState, serviceId: string): JuntaLoan | null {
  return (ensureGovernment(state).loans ?? []).find(
    (l) => l.serviceId === serviceId && (l.status === 'ativo' || l.status === 'incumprimento'),
  ) ?? null
}

/** Cria o empréstimo (o dinheiro já saiu do orçamento na aprovação). */
export function createJuntaLoan(state: WorldState, service: Service, principal: number, borrowerName?: string): JuntaLoan {
  const gov = ensureGovernment(state)
  gov.loans ??= []
  const loan: JuntaLoan = {
    id: `loan_${state.clock.totalTicks}_${service.id}`,
    serviceId: service.id,
    serviceName: service.name,
    borrowerName: borrowerName ?? service.name,
    principal: round2(principal),
    outstanding: round2(principal),
    monthlyPayment: loanMonthlyPayment(principal),
    dailyPayment: loanDailyPayment(principal),
    startTick: state.clock.totalTicks,
    lastPaymentMonthKey: monthKey(state),
    lastPaymentDayKey: dayKey(state), // primeira prestação amanhã
    missedPayments: 0,
    status: 'ativo',
  }
  gov.loans.unshift(loan)
  gov.loans = gov.loans.slice(0, 40)
  return loan
}

export interface LoanRepaymentReport {
  paid: number
  missed: JuntaLoan[]
  settled: JuntaLoan[]
  defaulted: JuntaLoan[]
}

/** Cobrança diária das prestações. Corre no virar do dia (newDay). */
export function stepLoanRepayments(state: WorldState): LoanRepaymentReport {
  const report: LoanRepaymentReport = { paid: 0, missed: [], settled: [], defaulted: [] }
  const gov = ensureGovernment(state)
  const key = dayKey(state)
  for (const loan of gov.loans ?? []) {
    if (loan.status !== 'ativo' || loan.outstanding <= 0) continue
    loan.dailyPayment ??= loanDailyPayment(loan.principal)
    if (!loan.lastPaymentDayKey) {
      // Save mensal antigo: se já pagou este mês, o diário começa amanhã.
      loan.lastPaymentDayKey = loan.lastPaymentMonthKey === monthKey(state) ? key : ''
      if (loan.lastPaymentDayKey === key) continue
    }
    if (loan.lastPaymentDayKey === key) continue
    loan.lastPaymentDayKey = key
    loan.lastPaymentMonthKey = monthKey(state)
    const service = state.services.find((s) => s.id === loan.serviceId)
    const due = Math.min(loan.dailyPayment, loan.outstanding)
    const available = service && !service.permanentlyClosed
      ? Math.max(0, round2(service.cash - LOAN_CASH_FLOOR))
      : 0
    const paid = round2(Math.min(due, available))
    if (paid > 0 && service) {
      service.cash = round2(service.cash - paid)
      service.dailyExpenses = round2(service.dailyExpenses + paid)
      loan.outstanding = round2(loan.outstanding - paid)
      const before = gov.budget
      gov.budget = round2(Math.min(BUDGET_CAP, gov.budget + paid))
      const credited = round2(gov.budget - before)
      if (credited > 0) recordLedger(state, `Reembolso empréstimo: ${loan.serviceName}`, credited)
      report.paid = round2(report.paid + paid)
    }
    if (loan.outstanding <= 0) {
      loan.status = 'liquidado'
      loan.outstanding = 0
      report.settled.push(loan)
      addDiaryEntry(state, {
        category: 'governo',
        title: `Empréstimo liquidado: ${loan.serviceName}`,
        text: `${loan.serviceName} terminou de reembolsar à Junta o empréstimo de ${eur(loan.principal)} — dívida a zero, negócio de pé pelos próprios meios.`,
        locationId: service?.locationId ?? 'praca',
      })
      continue
    }
    if (paid < due) {
      loan.missedPayments += 1
      const owner = service?.ownerId ? state.residents.find((r) => r.id === service.ownerId) : undefined
      if (owner) shiftMood(owner, -5)
      if (loan.missedPayments >= LOAN_MAX_MISSED) {
        loan.status = 'incumprimento'
        report.defaulted.push(loan)
        addDiaryEntry(state, {
          category: 'governo',
          title: `Incumprimento grave: ${loan.serviceName}`,
          text: `${loan.serviceName} falhou ${loan.missedPayments} prestações diárias do empréstimo da Junta e ainda deve ${eur(loan.outstanding)} de ${eur(loan.principal)}. A Junta declara incumprimento grave: o negócio encerra e é posto à venda, e a dívida abate no preço da venda.`,
          locationId: service?.locationId ?? 'praca',
          isMilestone: true,
        })
      } else {
        report.missed.push(loan)
        if (loan.missedPayments % 30 === 0) addDiaryEntry(state, {
          category: 'governo',
          title: `Prestações diárias em falta: ${loan.serviceName}`,
          text: `${loan.serviceName} já falhou ${loan.missedPayments} prestações diárias do empréstimo da Junta (em dívida ${eur(loan.outstanding)}). Com ${LOAN_MAX_MISSED} dias em falta, a Junta encerra o negócio e põe-no à venda. Sem empréstimo novo enquanto este não estiver liquidado.`,
          locationId: service?.locationId ?? 'praca',
        })
      }
    }
  }
  return report
}

/** Na venda de um negócio com dívida, a parte da Junta abate no
 *  empréstimo; o que sobrar da dívida fica registado como perdoado
 *  (o novo dono começa limpo). Devolve texto para o diário/mensagem. */
export function settleLoanOnSale(state: WorldState, serviceId: string, juntaShare: number): string | null {
  const loan = activeLoanFor(state, serviceId)
  if (!loan) return null
  const abated = round2(Math.min(loan.outstanding, Math.max(0, juntaShare)))
  const forgiven = round2(loan.outstanding - abated)
  loan.outstanding = 0
  loan.status = 'liquidado'
  return forgiven > 0
    ? `A dívida de ${loan.serviceName} à Junta foi abatida em ${eur(abated)} com a parte da Junta na venda; os restantes ${eur(forgiven)} ficaram perdoados e o novo dono começa sem dívida.`
    : `A dívida de ${loan.serviceName} à Junta (${eur(abated)}) foi liquidada com a parte da Junta na venda.`
}
